import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { etsyClient } from "@/lib/integrations/etsy";

/** Stuurt track & trace van een bestelling naar Etsy (markeert de receipt als verzonden). Enkel op uitdrukkelijke klik. */
export async function POST(req: Request) {
  try {
    const { orgId, orderId } = await req.json();
    const { sb } = await requireOrgAccess(orgId);
    const { data: o } = await sb.from("orders").select("etsy_receipt_id,tracking_number,carrier").eq("id", orderId).eq("org_id", orgId).single();
    if (!o?.etsy_receipt_id) throw new HttpError(400, "Dit is geen Etsy-bestelling.");
    if (!o.tracking_number || !o.carrier) throw new HttpError(400, "Vul eerst vervoerder en trackingnummer in.");
    const { integ, call } = await etsyClient(sb, orgId);
    await call(`/shops/${integ.config.shop_id}/receipts/${o.etsy_receipt_id}/tracking`, { method: "POST", body: JSON.stringify({ tracking_code: o.tracking_number, carrier_name: o.carrier }) });
    await sb.from("orders").update({ status: "shipped", shipped_at: new Date().toISOString() }).eq("id", orderId);
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
