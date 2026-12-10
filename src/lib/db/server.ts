/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { Query, type Adapter, type Row } from "./query";

/** Firebase Admin. Sleutel staat enkel op de server (FIREBASE_SERVICE_ACCOUNT, JSON of base64-JSON). */
function adminApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw && process.env.FIRESTORE_EMULATOR_HOST) return initializeApp({ projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET });
  if (!raw) throw new HttpError(500, "FIREBASE_SERVICE_ACCOUNT ontbreekt op de server.");
  const json = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
  return initializeApp({ credential: cert(json), projectId: json.project_id, storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET });
}
let _fs: Firestore | null = null;
export function adminDb(): Firestore {
  if (!_fs) { _fs = getFirestore(adminApp()); try { _fs.settings({ ignoreUndefinedProperties: true }); } catch { /* al ingesteld */ } }
  return _fs;
}
export const adminAuth = () => getAuth(adminApp());
export const adminBucket = () => getStorage(adminApp()).bucket();

function adapterFor(orgId: string | null, uid: string | null): Adapter {
  const fs = adminDb();
  return {
    async get(t, id) {
      const s = await fs.collection(t).doc(id).get();
      if (!s.exists) return null;
      const r = { ...(s.data() as any), id: s.id } as Row;
      if (orgId && t !== "organizations" && t !== "memberships" && r.org_id !== orgId) return null;
      if (orgId && t === "organizations" && s.id !== orgId) return null;
      return r;
    },
    async list(t, eq) {
      let q: FirebaseFirestore.Query = fs.collection(t);
      for (const [c, v] of eq) q = q.where(c, "==", v);
      const s = await q.get();
      return s.docs.map((d) => ({ ...(d.data() as any), id: d.id }) as Row);
    },
    async create(t, id, data) { await fs.collection(t).doc(id).create(data); },
    async patch(t, id, data) { await fs.collection(t).doc(id).update(data); },
    async remove(t, id) { await fs.collection(t).doc(id).delete(); },
    newId(t) { return fs.collection(t).doc().id; },
    scopeOrg() { return orgId; },
    uid() { return uid; },
    async audit(t, id, action, oldRow, newRow) {
      const org = (newRow ?? oldRow)?.org_id ?? (t === "organizations" ? id : orgId);
      if (!org) return;
      const strip = (r: Row | null) => (r ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== "secret_enc")) : null);
      const ref = fs.collection("audit_log").doc();
      await ref.set({ id: ref.id, org_id: org, table_name: t, record_id: id, action, changed_by: uid, changed_at: new Date().toISOString(), old_data: strip(oldRow), new_data: strip(newRow) });
    },
  };
}
/** Query-bouwer met automatische begrenzing op één organisatie. */
export function serverDb(orgId: string | null, uid: string | null = null) {
  const a = adapterFor(orgId, uid);
  return { from: <T = any[]>(t: string) => new Query<T>(a, t) };
}
export type ServerDb = ReturnType<typeof serverDb>;

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export function errorResponse(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  const message = e instanceof Error ? e.message : "Onbekende fout";
  if (status === 500) console.error(e);
  return Response.json({ error: message }, { status });
}

export async function requireUser(req: Request) {
  const h = req.headers.get("authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) throw new HttpError(401, "Niet aangemeld");
  try { const t = await adminAuth().verifyIdToken(token); return { uid: t.uid, email: t.email ?? null }; }
  catch { throw new HttpError(401, "Sessie verlopen, meld opnieuw aan."); }
}
export async function roleOf(orgId: string, uid: string) {
  const s = await adminDb().collection("memberships").doc(`${orgId}_${uid}`).get();
  return s.exists ? (s.data()!.role as string) : null;
}
/** Vereist een aangemelde gebruiker met schrijfrechten (of beheerdersrechten) in de organisatie. */
export async function requireOrgAccess(req: Request, orgId: string, admin = false, allowRead = false) {
  if (!orgId || typeof orgId !== "string") throw new HttpError(400, "Organisatie ontbreekt");
  const user = await requireUser(req);
  const role = await roleOf(orgId, user.uid);
  if (!role) throw new HttpError(403, "Geen toegang");
  if (!allowRead && role === "accountant") throw new HttpError(403, "Alleen-lezen rol");
  if (admin && !["owner", "admin"].includes(role)) throw new HttpError(403, "Enkel beheerders");
  return { sb: serverDb(orgId, user.uid), user, role };
}
export function appUrl(req: Request) {
  return process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || new URL(req.url).origin;
}
