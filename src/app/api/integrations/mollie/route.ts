import { randomBytes } from "node:crypto";
import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { encrypt } from "@/lib/integrations/crypto";

export async function POST(req: Request) {
  try {
    const { orgId, apiKey } = await req.json();
    const { sb } = await requireOrgAccess(orgId, true);
    if (!/^(live|test)_\w{20,}$/.test(apiKey ?? "")) throw new HttpError(400, "Ongeldige Mollie API-sleutel (live_… of test_…).");
    const check = await fetch("https://api.mollie.com/v2/methods", { headers: { authorization: `Bearer ${apiKey}` }, cache: "no-store" });
    if (!check.ok) throw new HttpError(400, "Mollie weigert deze sleutel.");
    const { data: existing } = await sb.from("integrations").select("config").eq("org_id", orgId).eq("provider", "mollie").maybeSingle();
    const config = { ...(existing?.config ?? {}), webhook_token: existing?.config?.webhook_token ?? randomBytes(32).toString("hex"), mode: apiKey.startsWith("live_") ? "live" : "test" };
    const { error } = await sb.from("integrations").upsert({ org_id: orgId, provider: "mollie", status: "connected", config, secret_enc: encrypt(apiKey), connected_at: new Date().toISOString() }, { onConflict: "org_id,provider" });
    if (error) throw new HttpError(500, error.message);
    const { data: org } = await sb.from("organizations").select("payment_methods").eq("id", orgId).single();
    await sb.from("organizations").update({ payment_methods: { ...(org?.payment_methods ?? {}), mollie: true } }).eq("id", orgId);
    return Response.json({ ok: true, mode: config.mode });
  } catch (e) { return errorResponse(e); }
}
