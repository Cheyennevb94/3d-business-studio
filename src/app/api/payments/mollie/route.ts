import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { decrypt } from "@/lib/integrations/crypto";
import { appUrl } from "@/lib/supabase/anon";
import { D } from "@/lib/core/money";

/** Maakt een Mollie-betaallink voor het openstaande bedrag van een factuur. */
export async function POST(req: Request) {
  try {
    const { orgId, invoiceId } = await req.json();
    const { sb } = await requireOrgAccess(orgId, true);
    const { data: integ } = await sb.from("integrations").select("*").eq("org_id", orgId).eq("provider", "mollie").maybeSingle();
    if (!integ?.secret_enc) throw new HttpError(400, "Mollie is niet gekoppeld (Instellingen → Integraties).");
    const { data: inv } = await sb.from("invoices").select("id,number,payable,amount_paid,status").eq("id", invoiceId).eq("org_id", orgId).single();
    if (!inv || inv.status === "draft") throw new HttpError(400, "Maak de factuur eerst definitief.");
    const open = D(inv.payable).minus(D(inv.amount_paid));
    if (open.lte(0)) throw new HttpError(400, "Er staat niets meer open.");
    const base = appUrl(req);
    const res = await fetch("https://api.mollie.com/v2/payments", {
      method: "POST",
      headers: { authorization: `Bearer ${decrypt(integ.secret_enc)}`, "content-type": "application/json" },
      body: JSON.stringify({
        amount: { currency: "EUR", value: open.toFixed(2) },
        description: `Factuur ${inv.number}`,
        redirectUrl: `${base}/offline?betaald=1`,
        webhookUrl: `${base}/api/webhooks/mollie?org=${orgId}&token=${integ.config.webhook_token}`,
        metadata: { org_id: orgId, invoice_id: inv.id },
      }),
    });
    const j = await res.json();
    if (!res.ok) throw new HttpError(502, j.detail ?? "Mollie-fout");
    await sb.from("payment_requests").insert({ org_id: orgId, invoice_id: inv.id, provider: "mollie", provider_id: j.id, checkout_url: j._links?.checkout?.href, amount: open.toFixed(2), status: j.status });
    return Response.json({ checkoutUrl: j._links?.checkout?.href, id: j.id });
  } catch (e) { return errorResponse(e); }
}
