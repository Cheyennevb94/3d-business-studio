import { randomBytes } from "node:crypto";
import { requireOrgAccess, errorResponse, HttpError } from "@/lib/db/server";
import { encrypt } from "@/lib/integrations/crypto";

/** Bewaart de instellingen van je Peppol access point. De API-sleutel wordt versleuteld opgeslagen. */
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const { sb } = await requireOrgAccess(req, b.orgId, true);
    if (!b.sendUrl || !/^https:\/\//.test(b.sendUrl)) throw new HttpError(400, "Geef een geldige https-verzend-URL van je provider.");
    const { data: existing } = await sb.from("integrations").select("*").eq("org_id", b.orgId).eq("provider", "peppol").maybeSingle();
    if (!b.apiKey && !existing?.secret_enc) throw new HttpError(400, "API-sleutel ontbreekt.");
    const config = {
      provider_name: String(b.providerName ?? "").slice(0, 80),
      send_url: b.sendUrl,
      auth_header: b.authHeader || "Authorization",
      auth_prefix: b.authPrefix ?? "Bearer ",
      sender_id: b.senderId ?? "",
      test_mode: !!b.testMode,
      webhook_token: existing?.config?.webhook_token || randomBytes(24).toString("hex"),
    };
    const row = { org_id: b.orgId, provider: "peppol", status: "connected", config, connected_at: new Date().toISOString(), last_error: null, ...(b.apiKey ? { secret_enc: encrypt(b.apiKey) } : {}) };
    const { error } = await sb.from("integrations").upsert(row, { onConflict: "org_id,provider" });
    if (error) throw new HttpError(400, error.message);
    return Response.json({ ok: true, webhookToken: config.webhook_token });
  } catch (e) { return errorResponse(e); }
}

export async function DELETE(req: Request) {
  try {
    const { orgId } = await req.json();
    const { sb } = await requireOrgAccess(req, orgId, true);
    await sb.from("integrations").update({ status: "disconnected", secret_enc: null }).eq("org_id", orgId).eq("provider", "peppol");
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
