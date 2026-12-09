import { supabaseAnon } from "@/lib/supabase/anon";
import { decrypt } from "@/lib/integrations/crypto";

/**
 * Mollie-webhook. Mollie stuurt enkel het betaal-ID; we halen de status zelf op bij Mollie (met jouw sleutel)
 * zodat een betaling pas als betaald geregistreerd wordt wanneer Mollie ze werkelijk bevestigt.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const org = url.searchParams.get("org");
  const token = url.searchParams.get("token");
  const form = await req.formData().catch(() => null);
  const id = form?.get("id")?.toString();
  if (!org || !token || !id || !/^tr_\w+$/.test(id)) return new Response("bad request", { status: 400 });
  const sb = supabaseAnon();
  const { data: integ, error } = await sb.rpc("webhook_integration", { p_org: org, p_provider: "mollie", p_token: token });
  if (error || !integ?.secret_enc) return new Response("unauthorized", { status: 401 });
  const res = await fetch(`https://api.mollie.com/v2/payments/${id}`, { headers: { authorization: `Bearer ${decrypt(integ.secret_enc)}` }, cache: "no-store" });
  if (!res.ok) return new Response("mollie error", { status: 502 });
  const p = await res.json();
  if (p.metadata?.org_id !== org) return new Response("mismatch", { status: 400 });
  if (p.status === "paid") {
    const method = p.method === "bancontact" ? "bancontact" : p.method === "paypal" ? "paypal" : "mollie";
    const { error: e2 } = await sb.rpc("webhook_record_payment", { p_org: org, p_token: token, p_invoice: p.metadata.invoice_id, p_amount: p.amount.value, p_provider: "mollie", p_provider_id: p.id, p_method: method });
    if (e2) return new Response(e2.message, { status: 500 });
  } else {
    await sb.rpc("webhook_payment_status", { p_org: org, p_token: token, p_provider: "mollie", p_provider_id: p.id, p_status: p.status });
  }
  return new Response("ok");
}
