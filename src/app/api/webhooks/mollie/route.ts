import { webhookIntegration, webhookRecordPayment, setRequestStatus } from "@/lib/db/ops";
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
  const integ = await webhookIntegration(org, "mollie", token).catch(() => null);
  if (!integ?.secret_enc) return new Response("unauthorized", { status: 401 });
  const res = await fetch(`https://api.mollie.com/v2/payments/${id}`, { headers: { authorization: `Bearer ${decrypt(integ.secret_enc)}` }, cache: "no-store" });
  if (!res.ok) return new Response("mollie error", { status: 502 });
  const p = await res.json();
  if (p.metadata?.org_id !== org) return new Response("mismatch", { status: 400 });
  if (p.status === "paid") {
    const method = p.method === "bancontact" ? "bancontact" : p.method === "paypal" ? "paypal" : "mollie";
    try { await webhookRecordPayment(org, p.metadata.invoice_id, Number(p.amount.value), "mollie", p.id, method); }
    catch (e) { return new Response((e as Error).message, { status: 500 }); }
  } else {
    await setRequestStatus(org, p.id, p.status);
  }
  return new Response("ok");
}
