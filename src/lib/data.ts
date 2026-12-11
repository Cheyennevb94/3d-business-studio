"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import { db, watch } from "./db/client";
import { useApp } from "./app-context";
import type { Row } from "./types";
import { toast } from "@/components/ui";

type Filter = [string, "eq" | "neq" | "gte" | "lte" | "in" | "is" | "ilike", any];
export interface ListOpts { select?: string; order?: [string, boolean?][]; filters?: Filter[]; limit?: number; realtime?: boolean; enabled?: boolean }

export function useList<T extends Row = Row>(table: string, opts: ListOpts = {}) {
  const sb = db();
  const { org } = useApp();
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(opts);
  const enabled = opts.enabled !== false;
  const reload = useCallback(async () => {
    if (!org || !enabled) { setLoading(false); return; }
    const o: ListOpts = JSON.parse(key);
    let q: any = sb.from(table).select(o.select ?? "*").eq("org_id", org.id);
    for (const [c, op, v] of o.filters ?? []) q = q[op](c, v);
    for (const [c, asc] of o.order ?? [["created_at", false]]) q = q.order(c, { ascending: !!asc, nullsFirst: false });
    q = q.limit(o.limit ?? 2000);
    const { data, error } = await q;
    if (error) toast.error(error.message);
    setRows((data ?? []) as T[]);
    setLoading(false);
  }, [sb, table, org, key, enabled]);
  useEffect(() => { reload(); }, [reload]);
  // synchronisatie tussen toestellen via Firestore-listeners
  useEffect(() => {
    if (!org || opts.realtime === false || !enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const stop = watch(table, org.id, () => { clearTimeout(timer); timer = setTimeout(reload, 300); });
    return () => { clearTimeout(timer); stop(); };
  }, [table, org, reload, opts.realtime, enabled]);
  return { rows, setRows, loading, reload };
}

export function useRecord<T extends Row = Row>(table: string, id: string | null | undefined, select = "*") {
  const sb = db();
  const [row, setRow] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!id) { setLoading(false); return; }
    const { data, error } = await sb.from(table).select(select).eq("id", id).maybeSingle();
    if (error) toast.error(error.message);
    setRow(data as unknown as T);
    setLoading(false);
  }, [sb, table, id, select]);
  useEffect(() => { reload(); }, [reload]);
  return { row, setRow, loading, reload };
}

/** Automatisch opslaan: houdt lokale wijzigingen bij en schrijft ze na 700 ms weg. */
export function useAutosave<T extends Row>(table: string, row: T | null, setRow: (r: T) => void, opts: { disabled?: boolean; onSaved?: (r: T) => void } = {}) {
  const sb = db();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const pending = useRef<Record<string, any>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowRef = useRef(row);
  rowRef.current = row;

  const flush = useCallback(async () => {
    const r = rowRef.current;
    const patch = pending.current;
    if (!r || !Object.keys(patch).length) return;
    pending.current = {};
    setState("saving");
    const { error } = await sb.from(table).update(patch).eq("id", r.id);
    if (error) { setState("error"); toast.error(error.message); pending.current = { ...patch, ...pending.current }; return; }
    setState("saved");
    opts.onSaved?.(rowRef.current!);
  }, [sb, table, opts]);

  const update = useCallback((patch: Partial<T>) => {
    if (!rowRef.current || opts.disabled) return;
    const next = { ...rowRef.current, ...patch } as T;
    rowRef.current = next;
    setRow(next);
    pending.current = { ...pending.current, ...patch };
    setState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  }, [setRow, flush, opts.disabled]);

  useEffect(() => {
    const h = () => { if (Object.keys(pending.current).length) flush(); };
    window.addEventListener("beforeunload", h);
    document.addEventListener("visibilitychange", h);
    return () => { window.removeEventListener("beforeunload", h); document.removeEventListener("visibilitychange", h); h(); };
  }, [flush]);
  return { update, state, flush };
}

export async function insertRow<T extends Row = Row>(table: string, orgId: string, values: Record<string, any>): Promise<T | null> {
  const sb = db();
  const { data, error } = await sb.from(table).insert({ org_id: orgId, ...values }).select().single();
  if (error) { toast.error(error.message); return null; }
  return data as T;
}
export async function updateRow(table: string, id: string, values: Record<string, any>) {
  const { error } = await db().from(table).update(values).eq("id", id);
  if (error) { toast.error(error.message); return false; }
  return true;
}
const CASCADE: Record<string, [string, string][]> = {
  invoices: [["invoice_lines", "invoice_id"], ["invoice_reminders", "invoice_id"]],
  quotes: [["quote_lines", "quote_id"]],
  orders: [["order_items", "order_id"], ["print_jobs", "order_id"]],
  printers: [["printer_maintenance", "printer_id"]],
};
/** Verwijdert een rij (en de onderliggende rijen, zoals de databank vroeger deed). */
export async function deleteRow(table: string, id: string) {
  for (const [child, fk] of CASCADE[table] ?? []) {
    const { error } = await db().from(child).delete().eq(fk, id);
    if (error) { toast.error(error.message); return false; }
  }
  const { error } = await db().from(table).delete().eq("id", id);
  if (error) { toast.error(error.message); return false; }
  return true;
}
export async function nextNumber(orgId: string, series: string): Promise<string | null> {
  const { data, error } = await db().rpc("next_number", { p_org: orgId, p_series: series });
  if (error) { toast.error(error.message); return null; }
  return data as string;
}
export async function signedUrl(path: string | null | undefined, seconds = 3600) {
  if (!path) return null;
  if (path.startsWith("data:")) return path;
  const { data } = await db().storage.from("org-files").createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}
export async function uploadFile(orgId: string, folder: string, file: File | Blob, name?: string) {
  const fname = (name ?? (file as File).name ?? "bestand").replace(/[^\w.\-]+/g, "_");
  const path = `${orgId}/${folder}/${Date.now()}-${fname}`;
  const { error } = await db().storage.from("org-files").upload(path, file, { upsert: false, contentType: (file as File).type || undefined });
  if (error) { toast.error(storageMessage(error.message)); return null; }
  return path;
}
export function useSignedUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let on = true; signedUrl(path).then((u) => on && setUrl(u)); return () => { on = false; }; }, [path]);
  return url;
}

/** Vertaalt Storage-fouten naar begrijpelijke taal (bv. als de opslag nog niet actief is). */
export function storageMessage(msg: string) {
  if (/storage\/unknown|bucket|not found|404|unauthorized|storage\/unauthorized/i.test(msg)) return "Bestandsopslag is nog niet actief. Dit wordt ingeschakeld zodra het Firebase Blaze-abonnement actief is.";
  return msg;
}

/**
 * Verkleint een logo in de browser tot max. 512 px en geeft een data-URL (PNG, of JPEG als PNG te groot is).
 * Zo werkt het logo ook zonder bestandsopslag en blijft het document klein genoeg voor de database.
 */
export async function logoToDataUrl(file: File, max = 512): Promise<string> {
  const src = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Dit beeld kan niet gelezen worden.")); i.src = src; });
  const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512;
  const k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  let out = c.toDataURL("image/png");
  if (out.length > 280_000) {
    const j = document.createElement("canvas"); j.width = c.width; j.height = c.height;
    const g = j.getContext("2d")!; g.fillStyle = "#ffffff"; g.fillRect(0, 0, j.width, j.height); g.drawImage(c, 0, 0);
    out = j.toDataURL("image/jpeg", 0.85);
  }
  if (out.length > 700_000) throw new Error("Dit logo is te groot. Gebruik een kleiner bestand.");
  return out;
}

/**
 * Upload een foto. Lukt de bestandsopslag (nog) niet, dan wordt de foto verkleind (max. 900 px, JPEG)
 * en als data-URL bewaard, zodat foto's ook zonder Firebase Storage werken.
 */
let storageDown = false;
export async function uploadImage(orgId: string, folder: string, file: File): Promise<string | null> {
  if (!storageDown) try {
    const fname = (file.name || "foto").replace(/[^\w.\-]+/g, "_");
    const path = `${orgId}/${folder}/${Date.now()}-${fname}`;
    const up = db().storage.from("org-files").upload(path, file, { upsert: false, contentType: file.type || undefined });
    const r = await Promise.race([up, new Promise<{ error: Error }>((ok) => setTimeout(() => ok({ error: new Error("timeout") }), 10_000))]);
    if (!r.error) return path;
    storageDown = true;
  } catch { storageDown = true; }
  try { return await imageToDataUrl(file, 900, true); }
  catch (err) { toast.error((err as Error).message); return null; }
}

export async function imageToDataUrl(file: File, max = 900, jpeg = true): Promise<string> {
  const src = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Deze foto kan niet gelezen worden (gebruik JPG of PNG).")); i.src = src; });
  const w0 = img.naturalWidth || max, h0 = img.naturalHeight || max;
  const k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
  const g = c.getContext("2d")!;
  if (jpeg) { g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(img, 0, 0, c.width, c.height);
  let out = c.toDataURL(jpeg ? "image/jpeg" : "image/png", 0.8);
  if (out.length > 250_000) out = c.toDataURL("image/jpeg", 0.6);
  if (out.length > 400_000) throw new Error("Deze foto is te groot.");
  return out;
}
