import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { sendUbl } from "@/lib/integrations/peppol";
import { deriveEndpoint } from "@/lib/core/ubl";

/** Verstuurt een definitieve factuur (UBL BIS 3.0) via de ingestelde Peppol-provider. */
export async function POST(req: Request) {
  try {
    const { orgId, invoiceId, xml, receiver } = await req.json();
    const { sb } = await requireOrgAccess(orgId);
    const { data: integ } = await sb.from("integrations").select("*").eq("org_id", orgId).eq("provider", "peppol").maybeSingle();
    if (!integ?.secret_enc || integ.status !== "connected") throw new HttpError(400, "Er is nog geen Peppol-provider gekoppeld (Instellingen → Integraties).");
    const { data: inv } = await sb.from("invoices").select("id,status,number").eq("id", invoiceId).eq("org_id", orgId).single();
    if (!inv || inv.status === "draft") throw new HttpError(400, "Enkel definitieve facturen kunnen via Peppol verstuurd worden.");
    if (typeof xml !== "string" || !xml.includes("urn:cen.eu:en16931")) throw new HttpError(400, "Ongeldig UBL-document.");
    const ep = receiver ? deriveEndpoint(receiver) : null;
    const receiverId = ep ? `${ep.scheme}:${ep.id}` : "";
    if (!receiverId) throw new HttpError(400, "De klant heeft geen Peppol-ID (ondernemingsnummer). Controleer de klantgegevens.");
    try {
      const r = await sendUbl(integ.config, integ.secret_enc, xml, receiverId);
      await sb.from("peppol_messages").insert({ org_id: orgId, invoice_id: inv.id, direction: "out", provider: integ.config.provider_name || "peppol", provider_message_id: r.id || null, status: r.status, detail: `Naar ${receiverId}` });
      await sb.from("invoices").update({ peppol_status: r.status, peppol_message_id: r.id || null }).eq("id", inv.id);
      return Response.json({ ok: true, id: r.id, status: r.status });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Verzenden mislukt";
      await sb.from("peppol_messages").insert({ org_id: orgId, invoice_id: inv.id, direction: "out", provider: integ.config.provider_name || "peppol", status: "error", detail: msg.slice(0, 1000) });
      await sb.from("integrations").update({ last_error: msg.slice(0, 500) }).eq("id", integ.id);
      throw new HttpError(502, msg);
    }
  } catch (e) { return errorResponse(e); }
}
