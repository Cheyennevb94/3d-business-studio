import { supabaseAnon } from "@/lib/supabase/anon";
import { parseUbl } from "@/lib/core/ubl";

/**
 * Webhook voor je Peppol-provider. URL: /api/webhooks/peppol?org=<org-id>&token=<webhook-token>
 * JSON-body:
 *  - status-update: { "type": "status", "messageId": "...", "status": "delivered" | "error" | ..., "detail": "..." }
 *  - inkomend document: { "type": "inbound", "messageId": "...", "sender": "0208:...", "xml": "<Invoice ...>" }
 * Inkomende XML mag ook rechtstreeks (content-type application/xml) met header X-Message-Id en X-Peppol-Sender.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const org = url.searchParams.get("org") ?? "";
  const token = url.searchParams.get("token") ?? "";
  const sb = supabaseAnon();
  try {
    const ct = req.headers.get("content-type") ?? "";
    let body: { type?: string; messageId?: string; status?: string; detail?: string; sender?: string; xml?: string };
    if (ct.includes("xml")) body = { type: "inbound", xml: await req.text(), messageId: req.headers.get("x-message-id") ?? undefined, sender: req.headers.get("x-peppol-sender") ?? undefined };
    else body = await req.json();
    if (body.type === "inbound") {
      if (!body.xml || body.xml.length > 5_000_000) return new Response("bad xml", { status: 400 });
      const parsed = parseUbl(body.xml);
      const messageId = body.messageId || `in-${Date.now()}`;
      const { error } = await sb.rpc("webhook_peppol_inbound", {
        p_org: org, p_token: token, p_message_id: messageId, p_sender: body.sender ?? "", p_xml_path: null,
        p_parsed: { ...parsed, xml: body.xml.length < 900_000 ? body.xml : undefined },
      });
      if (error) return new Response("unauthorized", { status: 401 });
      return Response.json({ ok: true });
    }
    if (!body.messageId || !body.status) return new Response("bad request", { status: 400 });
    const { error } = await sb.rpc("webhook_peppol_status", { p_org: org, p_token: token, p_message_id: body.messageId, p_status: String(body.status).slice(0, 40), p_detail: body.detail ?? "" });
    if (error) return new Response("unauthorized", { status: 401 });
    return Response.json({ ok: true });
  } catch {
    return new Response("error", { status: 400 });
  }
}
