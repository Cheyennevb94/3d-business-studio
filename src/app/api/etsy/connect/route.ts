import { cookies } from "next/headers";
import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { appUrl } from "@/lib/supabase/anon";
import { encrypt } from "@/lib/integrations/crypto";
import { ETSY_SCOPES, etsyConfigured, pkce } from "@/lib/integrations/etsy";

/** Start de Etsy OAuth-flow (PKCE). De verifier wordt versleuteld in een httpOnly-cookie bewaard. */
export async function GET(req: Request) {
  try {
    const orgId = new URL(req.url).searchParams.get("org") ?? "";
    await requireOrgAccess(orgId, true);
    if (!etsyConfigured()) throw new HttpError(400, "Etsy-API-sleutel (keystring + shared secret) is nog niet ingesteld op de server.");
    const { verifier, challenge, state } = pkce();
    const redirect = `${appUrl(req)}/api/etsy/callback`;
    (await cookies()).set("etsy_oauth", encrypt(JSON.stringify({ verifier, state, orgId })), { httpOnly: true, secure: true, sameSite: "lax", path: "/api/etsy", maxAge: 600 });
    const u = new URL("https://www.etsy.com/oauth/connect");
    u.search = new URLSearchParams({ response_type: "code", client_id: process.env.ETSY_KEYSTRING!, redirect_uri: redirect, scope: ETSY_SCOPES.join(" "), state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    return Response.redirect(u.toString(), 302);
  } catch (e) { return errorResponse(e); }
}
