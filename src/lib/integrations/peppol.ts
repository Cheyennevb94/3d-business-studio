import { decrypt } from "@/lib/integrations/crypto";

/**
 * Generieke Peppol access point-adapter.
 * Elke erkende Peppol-provider heeft een eigen API. Deze adapter werkt met providers die een UBL-document
 * via HTTP POST aanvaarden met een API-sleutel (Bearer of eigen header) en een bericht-ID teruggeven.
 * Statusupdates en inkomende facturen komen binnen via /api/webhooks/peppol (beveiligd met een token).
 */
export type PeppolConfig = {
  provider_name?: string;
  send_url?: string;
  auth_header?: string; // bv. "Authorization" of "X-Api-Key"
  auth_prefix?: string; // bv. "Bearer "
  sender_id?: string;   // bv. 0208:0123456789
  webhook_token?: string;
  test_mode?: boolean;
};

export async function sendUbl(cfg: PeppolConfig, secretEnc: string, xml: string, receiverId: string) {
  if (!cfg.send_url) throw new Error("Geen verzend-URL van je Peppol-provider ingesteld.");
  const headers: Record<string, string> = { "content-type": "application/xml", accept: "application/json" };
  headers[cfg.auth_header || "Authorization"] = `${cfg.auth_prefix ?? "Bearer "}${decrypt(secretEnc)}`;
  if (receiverId) headers["X-Peppol-Receiver"] = receiverId;
  if (cfg.sender_id) headers["X-Peppol-Sender"] = cfg.sender_id;
  const res = await fetch(cfg.send_url, { method: "POST", headers, body: xml });
  const text = await res.text();
  let j: Record<string, unknown> = {};
  try { j = JSON.parse(text); } catch { /* geen JSON */ }
  if (!res.ok) throw new Error(`Provider weigerde (${res.status}): ${String(j.message ?? j.error ?? text).slice(0, 300)}`);
  const id = String(j.id ?? j.messageId ?? j.message_id ?? j.documentId ?? j.uuid ?? res.headers.get("location") ?? "");
  const status = String(j.status ?? "submitted");
  return { id, status, raw: text.slice(0, 1000) };
}
