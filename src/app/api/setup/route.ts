import { readFileSync } from "node:fs";
import { join } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { getApps } from "firebase-admin/app";
import { getSecurityRules } from "firebase-admin/security-rules";
import { adminBucket, adminDb, errorResponse, HttpError } from "@/lib/db/server";

export const maxDuration = 60;

/**
 * Eenmalige/herhaalbare installatie van Firebase vanaf de server: beveiligingsregels publiceren,
 * CORS op de opslag zetten (nodig voor PDF-logo's en exports) en het app-domein toelaten voor aanmelden.
 * Beveiligd met de geheime SETUP_KEY (enkel bekend op de server).
 */
export async function POST(req: Request) {
  try {
    const key = process.env.SETUP_KEY ?? "";
    const given = req.headers.get("x-setup-key") ?? "";
    if (!key || given.length !== key.length || !timingSafeEqual(Buffer.from(given), Buffer.from(key))) throw new HttpError(401, "Ongeldige sleutel");
    const { domains = [] } = (await req.json().catch(() => ({}))) as { domains?: string[] };
    adminDb();
    const app = getApps()[0]!;
    const out: Record<string, unknown> = {};
    const rules = getSecurityRules(app);
    const fsRules = readFileSync(join(process.cwd(), "firebase/firestore.rules"), "utf8");
    const stRules = readFileSync(join(process.cwd(), "firebase/storage.rules"), "utf8");
    out.firestoreRules = (await rules.releaseFirestoreRulesetFromSource(fsRules)).name;
    out.storageRules = (await rules.releaseStorageRulesetFromSource(stRules, adminBucket().name)).name;
    const origins = [...new Set([...domains.map((d) => `https://${d}`), "http://localhost:3000"])];
    await adminBucket().setCorsConfiguration([{ origin: origins, method: ["GET", "HEAD"], responseHeader: ["Content-Type"], maxAgeSeconds: 3600 }]);
    out.cors = origins;
    // aanmelden: domeinen toelaten en e-mail/wachtwoord + e-maillink aanzetten
    const token = (await app.options.credential!.getAccessToken()).access_token;
    const project = app.options.projectId;
    const base = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
    const cur = await fetch(base, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
    const authorized = [...new Set([...(cur.authorizedDomains ?? []), ...domains])];
    const res = await fetch(`${base}?updateMask=authorizedDomains,signIn.email.enabled,signIn.email.passwordRequired`, {
      method: "PATCH", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ authorizedDomains: authorized, signIn: { email: { enabled: true, passwordRequired: false } } }),
    });
    out.auth = res.ok ? { authorizedDomains: authorized } : { error: await res.text() };
    return Response.json(out);
  } catch (e) { return errorResponse(e); }
}
