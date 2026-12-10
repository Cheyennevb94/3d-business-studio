"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, onSnapshot, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from "firebase/firestore";
import { getAuth, connectAuthEmulator, type Auth } from "firebase/auth";
import { getStorage, ref, uploadBytes, getDownloadURL, getBlob, connectStorageEmulator, type FirebaseStorage } from "firebase/storage";
import { connectFirestoreEmulator } from "firebase/firestore";
import { firebaseApp } from "./firebase";
import { Query, type Adapter, type Row, type Result } from "./query";

const EMU = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === "1";
let fs: Firestore | null = null;
export function firestore() {
  if (fs) return fs;
  const app = firebaseApp();
  try {
    // offline cache + synchronisatie tussen tabbladen
    fs = EMU ? initializeFirestore(app, { ignoreUndefinedProperties: true }) : initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    if (EMU) connectFirestoreEmulator(fs, "127.0.0.1", 8080);
  } catch {
    fs = getFirestore(app);
  }
  return fs;
}
let _auth: Auth | null = null;
export const auth = () => {
  if (_auth) return _auth;
  _auth = getAuth(firebaseApp());
  if (EMU) connectAuthEmulator(_auth, "http://127.0.0.1:9099", { disableWarnings: true });
  return _auth;
};
let _st: FirebaseStorage | null = null;
function storage() {
  if (_st) return _st;
  _st = getStorage(firebaseApp());
  if (EMU) connectStorageEmulator(_st, "127.0.0.1", 9199);
  return _st;
}

let activeOrg: string | null = null;
export function setActiveOrg(id: string | null) { activeOrg = id; }
export function getActiveOrg() { return activeOrg; }

function makeAdapter(orgOverride?: string): Adapter {
  return {
  async get(t, id) { const s = await getDoc(doc(firestore(), t, id)); return s.exists() ? ({ ...(s.data() as any), id: s.id } as Row) : null; },
  async list(t, eq) {
    const q = query(collection(firestore(), t), ...eq.map(([c, v]) => where(c, "==", v)));
    const s = await getDocs(q);
    return s.docs.map((d) => ({ ...(d.data() as any), id: d.id }) as Row);
  },
  async create(t, id, data) { await setDoc(doc(firestore(), t, id), data); },
  async patch(t, id, data) { await updateDoc(doc(firestore(), t, id), data); },
  async remove(t, id) { await deleteDoc(doc(firestore(), t, id)); },
  newId(t) { return doc(collection(firestore(), t)).id; },
  scopeOrg() { return orgOverride ?? activeOrg; },
  uid() { return auth().currentUser?.uid ?? null; },
  async audit(t, id, action, oldRow, newRow) {
    // auditlog: aanmaken/verwijderen, statuswijzigingen en wijzigingen aan instellingen
    if (action === "UPDATE" && !["organizations", "integrations", "payments"].includes(t) && oldRow?.status === newRow?.status) return;
    const org = (newRow ?? oldRow)?.org_id ?? (t === "organizations" ? id : activeOrg);
    if (!org) return;
    const strip = (r: Row | null) => (r ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== "secret_enc")) : null);
    try {
      const ref2 = doc(collection(firestore(), "audit_log"));
      await setDoc(ref2, { id: ref2.id, org_id: org, table_name: t, record_id: id, action, changed_by: auth().currentUser?.uid ?? null, changed_at: new Date().toISOString(), old_data: strip(oldRow), new_data: strip(newRow) });
    } catch { /* audit mag de handeling niet blokkeren */ }
  },
  };
}
const adapter = makeAdapter();

/** Haalt een ID-token op voor serveraanroepen. */
export async function idToken() { return (await auth().currentUser?.getIdToken()) ?? ""; }
/** fetch naar eigen API met aanmelding. */
export async function api(path: string, body?: unknown, method = "POST") {
  return fetch(path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${await idToken()}` }, body: body === undefined ? undefined : JSON.stringify(body) });
}

const storageApi = {
  from(_bucket: string) {
    void _bucket;
    const st = storage;
    return {
      async upload(path: string, file: Blob, o: { contentType?: string; upsert?: boolean } = {}) {
        try { await uploadBytes(ref(st(), path), file, o.contentType ? { contentType: o.contentType } : undefined); return { data: { path }, error: null }; }
        catch (e: any) { return { data: null, error: { message: e.message } }; }
      },
      async createSignedUrl(path: string, _s?: number) {
        void _s;
        try { return { data: { signedUrl: await getDownloadURL(ref(st(), path)) }, error: null }; } catch (e: any) { return { data: null, error: { message: e.message } }; }
      },
      async download(path: string) {
        try { return { data: await getBlob(ref(st(), path)), error: null }; } catch (e: any) { return { data: null, error: { message: e.message } }; }
      },
    };
  },
};

export const dbClient = {
  from: <T = any[]>(t: string) => new Query<T>(adapter, t),
  async rpc(name: string, args: Record<string, unknown> = {}): Promise<Result<any>> {
    try {
      const res = await api(`/api/rpc/${name}`, args);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return { data: null, error: { message: j.error ?? `Fout ${res.status}` } };
      return { data: j.data ?? null, error: null };
    } catch (e: any) { return { data: null, error: { message: e.message } }; }
  },
  storage: storageApi,
};
/** Databank-API; geef een org-ID mee om expliciet op een andere organisatie te werken (bv. demo). */
export function db(orgId?: string) { return orgId ? { ...dbClient, from: <T = any[]>(t: string) => new Query<T>(makeAdapter(orgId), t) } : dbClient; }

/** Realtime: roept `cb` aan bij elke wijziging in een collectie van de organisatie (sync tussen toestellen). */
export function watch(table: string, orgId: string, cb: () => void) {
  let first = true;
  return onSnapshot(query(collection(firestore(), table), where("org_id", "==", orgId)), { includeMetadataChanges: false }, () => { if (first) { first = false; return; } cb(); }, () => {});
}
