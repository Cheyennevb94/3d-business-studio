import { cookies } from "next/headers";
import { requireOrgAccess, errorResponse, HttpError, appUrl } from "@/lib/db/server";
import { encrypt } from "@/lib/integrations/crypto";
import { ETSY_SCOPES, etsyConfigured, pkce } from "@/lib/integrations/etsy";

/** Start de Etsy OAuth-flow (PKCE). De verifier wordt versleuteld in een httpOnly-cookie bewaard. */
export async function POST(req: Request) {
  try {
    const { orgId } = await req.json();
    const { user } = await requireOrgAccess(req, orgId, true);
    if (!etsyConfigured()) throw new HttpError(400, "Etsy-API-sleutel (keystring + shared secret) is nog niet ingesteld op de server.");
    const { verifier, challenge, state } = pkce();
    const redirect = `${appUrl(req)}/api/etsy/callback`;
    (await cookies()).set("etsy_oauth", encrypt(JSON.stringify({ verifier, state, orgId, uid: user.uid, exp: Date.now() + 600000 })), { httpOnly: true, secure: true, sameSite: "lax", path: "/api/etsy", maxAge: 600 });
    const u = new URL("https://www.etsy.com/oauth/connect");
    u.search = new URLSearchParams({ response_type: "code", client_id: process.env.ETSY_KEYSTRING!, redirect_uri: redirect, scope: ETSY_SCOPES.join(" "), state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    return Response.json({ url: u.toString() });
  } catch (e) { return errorResponse(e); }
}
