import { cookies } from "next/headers";
import { serverDb, roleOf, appUrl } from "@/lib/db/server";
import { encrypt, decrypt } from "@/lib/integrations/crypto";
import { apiKeyHeader, exchangeCode } from "@/lib/integrations/etsy";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const base = appUrl(req);
  const back = (msg: string) => Response.redirect(`${base}/etsy?status=${encodeURIComponent(msg)}`, 302);
  try {
    const jar = await cookies();
    const raw = jar.get("etsy_oauth")?.value;
    jar.delete({ name: "etsy_oauth", path: "/api/etsy" });
    if (url.searchParams.get("error")) return back(`Etsy weigerde: ${url.searchParams.get("error_description") ?? url.searchParams.get("error")}`);
    if (!raw) return back("Sessie verlopen, probeer opnieuw.");
    const { verifier, state, orgId, uid, exp } = JSON.parse(decrypt(raw));
    if (!exp || Date.now() > exp) return back("Sessie verlopen, probeer opnieuw.");
    if (state !== url.searchParams.get("state")) return back("Ongeldige status (state).");
    if (!["owner", "admin"].includes((await roleOf(orgId, uid)) ?? "")) return back("Geen beheerdersrechten.");
    const sb = serverDb(orgId, uid);
    const tokens = await exchangeCode(url.searchParams.get("code") ?? "", verifier, `${base}/api/etsy/callback`);
    const me = await fetch("https://api.etsy.com/v3/application/users/me", { headers: { "x-api-key": apiKeyHeader(), authorization: `Bearer ${tokens.access_token}` } }).then((r) => r.json());
    let shopName: string | null = null;
    if (me.shop_id) { const s = await fetch(`https://api.etsy.com/v3/application/shops/${me.shop_id}`, { headers: { "x-api-key": apiKeyHeader() } }).then((r) => r.json()).catch(() => null); shopName = s?.shop_name ?? null; }
    const { error } = await sb.from("integrations").upsert({ org_id: orgId, provider: "etsy", status: "connected", connected_at: new Date().toISOString(), last_error: null, secret_enc: encrypt(JSON.stringify(tokens)), config: { user_id: me.user_id, shop_id: me.shop_id, shop_name: shopName } }, { onConflict: "org_id,provider" });
    if (error) return back(error.message);
    return back("verbonden");
  } catch (e) {
    return back((e as Error).message);
  }
}
