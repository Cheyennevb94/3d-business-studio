import { readFileSync } from "node:fs";
import { join } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { getApps } from "firebase-admin/app";
import { getSecurityRules } from "firebase-admin/security-rules";
import { adminBucket, adminDb, errorResponse, HttpError } from "@/lib/db/server";

export const maxDuration = 60;
const LOCATION = "europe-west1";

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
    const project = app.options.projectId ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const token = (await app.options.credential!.getAccessToken()).access_token;
    const gfetch = (url: string, init: RequestInit = {}) =>
      fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) } });
    const out: Record<string, unknown> = {};
    const step = async (name: string, fn: () => Promise<unknown>) => {
      try { out[name] = await fn(); } catch (e) { out[name] = { error: e instanceof Error ? e.message : String(e) }; }
    };

    // 1. Firestore-database (europe-west1) aanmaken als die nog niet bestaat
    await step("firestore", async () => {
      const db = await gfetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)`);
      if (db.ok) return "bestaat al";
      const r = await gfetch(`https://firestore.googleapis.com/v1/projects/${project}/databases?databaseId=(default)`, {
        method: "POST", body: JSON.stringify({ locationId: LOCATION, type: "FIRESTORE_NATIVE" }),
      });
      if (!r.ok) throw new Error(await r.text());
      for (let i = 0; i < 20; i++) {
        await new Promise((res) => setTimeout(res, 2000));
        if ((await gfetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)`)).ok) return "aangemaakt";
      }
      return "wordt aangemaakt";
    });

    // 2. Standaard opslag-bucket (vereist het Blaze-plan)
    await step("storage", async () => {
      const r = await gfetch(`https://firebasestorage.googleapis.com/v1beta/projects/${project}/defaultBucket`, {
        method: "POST", body: JSON.stringify({ location: LOCATION }),
      });
      if (r.ok) return "aangemaakt";
      const t = await r.text();
      if (r.status === 409 || /already exists/i.test(t)) return "bestaat al";
      throw new Error(t);
    });

    // 3. Beveiligingsregels publiceren
    const rules = getSecurityRules(app);
    await step("firestoreRules", async () => {
      const src = readFileSync(join(process.cwd(), "firebase/firestore.rules"), "utf8");
      return (await rules.releaseFirestoreRulesetFromSource(src)).name;
    });
    await step("storageRules", async () => {
      const src = readFileSync(join(process.cwd(), "firebase/storage.rules"), "utf8");
      return (await rules.releaseStorageRulesetFromSource(src, adminBucket().name)).name;
    });

    // 4. CORS op de opslag (PDF-logo's en exports)
    await step("cors", async () => {
      const origins = [...new Set([...domains.map((d) => `https://${d}`), "http://localhost:3000"])];
      await adminBucket().setCorsConfiguration([{ origin: origins, method: ["GET", "HEAD"], responseHeader: ["Content-Type"], maxAgeSeconds: 3600 }]);
      return origins;
    });

    // 5. Aanmelden: domeinen toelaten en e-mail/wachtwoord + e-maillink aanzetten
    await step("auth", async () => {
      const base = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
      const cur = await gfetch(base).then((r) => r.json());
      const authorized = [...new Set([...(cur.authorizedDomains ?? []), ...domains])];
      const res = await gfetch(`${base}?updateMask=authorizedDomains,signIn.email.enabled,signIn.email.passwordRequired`, {
        method: "PATCH",
        body: JSON.stringify({ authorizedDomains: authorized, signIn: { email: { enabled: true, passwordRequired: false } } }),
      });
      if (!res.ok) throw new Error(await res.text());
      return { authorizedDomains: authorized };
    });
    return Response.json(out);
  } catch (e) { return errorResponse(e); }
}
