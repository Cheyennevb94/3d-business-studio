/* eslint-disable @typescript-eslint/no-explicit-any */
import { SCHEMA } from "./schema";

/**
 * Kleine query-bouwer bovenop Firestore met een API die lijkt op die van PostgREST,
 * zodat dezelfde code in browser (Firebase JS SDK) en server (Admin SDK) werkt.
 * Gelijkheidsfilters gaan naar Firestore; overige filters, sortering en limieten gebeuren lokaal.
 */
export type Row = Record<string, any> & { id: string };
export interface Adapter {
  get(table: string, id: string): Promise<Row | null>;
  list(table: string, eq: [string, unknown][]): Promise<Row[]>;
  create(table: string, id: string, data: Record<string, unknown>): Promise<void>;
  patch(table: string, id: string, data: Record<string, unknown>): Promise<void>;
  remove(table: string, id: string): Promise<void>;
  newId(table: string): string;
  scopeOrg(): string | null; // org waarop queries automatisch begrensd worden
  uid(): string | null;
  audit?(table: string, id: string, action: string, oldRow: Row | null, newRow: Row | null): Promise<void>;
}
export interface Result<T = any> { data: T; error: { message: string; code?: string } | null; count?: number }

const UNSCOPED = new Set(["organizations", "memberships", "user_prefs"]);
const AUDITED = new Set(["customers", "invoices", "invoice_lines", "payments", "expenses", "organizations", "quotes", "products", "integrations", "recurring_invoices"]);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const uuid = () => (globalThis.crypto as Crypto).randomUUID();

export function coerce(table: string, v: Record<string, unknown>) {
  const s = SCHEMA[table];
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined) continue;
    if (s?.num.includes(k)) out[k] = x === null || x === "" ? null : typeof x === "number" ? x : Number.isFinite(Number(x)) ? Number(x) : null;
    else if (s?.bool.includes(k)) out[k] = x === null ? null : !!x;
    else out[k] = x;
  }
  return out;
}
export function withDefaults(table: string, v: Record<string, unknown>, uid: string | null) {
  const d = SCHEMA[table]?.defaults ?? {};
  const now = new Date().toISOString();
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(d)) {
    if (v[k] !== undefined) continue;
    out[k] = x === "$now" ? now : x === "$today" ? today() : x === "$uuid" ? uuid() : x === "$uid" ? uid : Array.isArray(x) ? [...x] : x && typeof x === "object" ? JSON.parse(JSON.stringify(x)) : x;
  }
  // alle kolommen bestaan (null als leeg), zoals in een SQL-rij
  for (const c of SCHEMA[table]?.cols ?? []) if (out[c] === undefined && v[c] === undefined && !(c in d)) out[c] = null;
  return { ...out, ...v };
}

type Op = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "is" | "ilike" | "like" | "notnull";
type F = { col: string; op: Op; val: any; not?: boolean } | { or: F[] };

function getv(r: Row, col: string) { return col.split(".").reduce((a: any, k) => (a == null ? a : a[k]), r); }
function cmp(a: any, b: any) {
  if (a == null && b == null) return 0; if (a == null) return 1; if (b == null) return -1;
  const na = typeof a === "number" || (typeof a === "string" && a !== "" && !isNaN(Number(a)) && !/^\d{4}-\d{2}/.test(a));
  const nb = typeof b === "number" || (typeof b === "string" && b !== "" && !isNaN(Number(b)) && !/^\d{4}-\d{2}/.test(b));
  if (na && nb) return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}
function like(v: any, pat: string, ci: boolean) {
  if (v == null) return false;
  const re = new RegExp("^" + String(pat).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".") + "$", ci ? "is" : "s");
  return re.test(String(v));
}
function test(r: Row, f: F): boolean {
  if ("or" in f) return f.or.some((x) => test(r, x));
  const v = getv(r, f.col);
  let ok: boolean;
  switch (f.op) {
    case "eq": ok = v === f.val || (v != null && f.val != null && String(v) === String(f.val)); break;
    case "neq": ok = !(v === f.val || (v != null && f.val != null && String(v) === String(f.val))); break;
    case "gt": ok = v != null && cmp(v, f.val) > 0; break;
    case "gte": ok = v != null && cmp(v, f.val) >= 0; break;
    case "lt": ok = v != null && cmp(v, f.val) < 0; break;
    case "lte": ok = v != null && cmp(v, f.val) <= 0; break;
    case "in": { const arr = Array.isArray(f.val) ? f.val : String(f.val).replace(/^\(|\)$/g, "").split(",").map((x) => x.trim()); ok = arr.some((x: any) => String(x) === String(v)); break; }
    case "is": ok = f.val === null || f.val === "null" ? v == null : f.val === "not.null" ? v != null : v === f.val; break;
    case "ilike": ok = like(v, f.val, true); break;
    case "like": ok = like(v, f.val, false); break;
    default: ok = true;
  }
  return f.not ? !ok : ok;
}
function parseOr(expr: string): F[] {
  return expr.split(/,(?![^(]*\))/).map((p) => { const [col, op, ...rest] = p.split("."); return { col, op: op as Op, val: rest.join(".") }; });
}
function project(r: Row, sel: string | null) {
  if (!sel || sel.trim() === "*" || sel.includes("*")) return r;
  const cols = sel.split(",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean);
  const out: Row = { id: r.id };
  for (const c of cols) out[c] = r[c] ?? null;
  return out;
}

export class Query<T = any[]> implements PromiseLike<Result<T>> {
  private filters: F[] = [];
  private orders: { col: string; asc: boolean }[] = [];
  private lim: number | null = null;
  private mode: "many" | "single" | "maybe" = "many";
  private action: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private payload: any = null;
  private sel: string | null = null;
  private returning = false;
  private conflict: string[] = [];
  private ignoreDup = false;
  constructor(private a: Adapter, private table: string) {}

  select(cols = "*", _o?: unknown) { if (this.action === "select") this.sel = cols; else this.returning = true; void _o; return this; }
  insert(v: any) { this.action = "insert"; this.payload = v; return this; }
  update(v: any) { this.action = "update"; this.payload = v; return this; }
  upsert(v: any, o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) { this.action = "upsert"; this.payload = v; this.conflict = (o.onConflict ?? "id").split(",").map((s) => s.trim()); this.ignoreDup = !!o.ignoreDuplicates; return this; }
  delete() { this.action = "delete"; return this; }
  eq(c: string, v: any) { this.filters.push({ col: c, op: "eq", val: v }); return this; }
  neq(c: string, v: any) { this.filters.push({ col: c, op: "neq", val: v }); return this; }
  gt(c: string, v: any) { this.filters.push({ col: c, op: "gt", val: v }); return this; }
  gte(c: string, v: any) { this.filters.push({ col: c, op: "gte", val: v }); return this; }
  lt(c: string, v: any) { this.filters.push({ col: c, op: "lt", val: v }); return this; }
  lte(c: string, v: any) { this.filters.push({ col: c, op: "lte", val: v }); return this; }
  in(c: string, v: any[]) { this.filters.push({ col: c, op: "in", val: v }); return this; }
  is(c: string, v: any) { this.filters.push({ col: c, op: "is", val: v }); return this; }
  ilike(c: string, v: any) { this.filters.push({ col: c, op: "ilike", val: v }); return this; }
  not(c: string, op: Op, v: any) { this.filters.push({ col: c, op, val: v, not: true }); return this; }
  or(expr: string) { this.filters.push({ or: parseOr(expr) }); return this; }
  order(c: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) { this.orders.push({ col: c, asc: o.ascending !== false }); return this; }
  limit(n: number) { this.lim = n; return this; }
  single(): Query<any> { this.mode = "single"; return this as unknown as Query<any>; }
  maybeSingle(): Query<any> { this.mode = "maybe"; return this as unknown as Query<any>; }

  then<R1 = Result<T>, R2 = never>(ok?: ((v: Result<T>) => R1 | PromiseLike<R1>) | null, bad?: ((e: unknown) => R2 | PromiseLike<R2>) | null): PromiseLike<R1 | R2> {
    return this.run().then(ok, bad);
  }

  private scoped() {
    const org = this.a.scopeOrg();
    if (org && !UNSCOPED.has(this.table) && !this.filters.some((f) => "col" in f && f.col === "org_id" && f.op === "eq" && !f.not)) this.filters.unshift({ col: "org_id", op: "eq", val: org });
    if (org && this.table === "organizations" && !this.filters.some((f) => "col" in f && f.col === "id")) this.filters.unshift({ col: "id", op: "eq", val: org });
  }
  private async fetchRows(): Promise<Row[]> {
    this.scoped();
    const idF = this.filters.find((f) => "col" in f && f.col === "id" && f.op === "eq" && !f.not) as { val: any } | undefined;
    let rows: Row[];
    if (idF) { const r = await this.a.get(this.table, String(idF.val)); rows = r ? [r] : []; }
    else {
      const eq = this.filters.filter((f): f is { col: string; op: Op; val: any } => "col" in f && f.op === "eq" && !f.not && !f.col.includes(".") && f.val !== null && f.val !== undefined).map((f) => [f.col, f.val] as [string, unknown]);
      rows = await this.a.list(this.table, eq);
    }
    rows = rows.filter((r) => this.filters.every((f) => test(r, f)));
    if (this.orders.length) rows.sort((x, y) => { for (const o of this.orders) { const c = cmp(getv(x, o.col), getv(y, o.col)); if (c) return o.asc ? c : -c; } return 0; });
    if (this.lim != null) rows = rows.slice(0, this.lim);
    return rows;
  }
  private shape(rows: Row[]): Result<any> {
    if (this.mode === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: rows.length ? "Meerdere rijen gevonden" : "Niet gevonden", code: "PGRST116" } };
    if (this.mode === "maybe") return { data: rows[0] ?? null, error: null };
    return { data: rows, error: null, count: rows.length };
  }
  private async run(): Promise<Result<any>> {
    try {
      const org = this.a.scopeOrg();
      const uid = this.a.uid();
      if (this.action === "select") return this.shape((await this.fetchRows()).map((r) => project(r, this.sel)));
      if (this.action === "insert" || this.action === "upsert") {
        const list: any[] = Array.isArray(this.payload) ? this.payload : [this.payload];
        const out: Row[] = [];
        for (const raw of list) {
          const v = { ...raw };
          if (org && !UNSCOPED.has(this.table)) { if (v.org_id && v.org_id !== org) throw new Error("Verkeerde organisatie"); v.org_id = org; }
          if (this.action === "upsert") {
            const keys = this.conflict;
            let existing: Row | null = null;
            if (keys.length === 1 && keys[0] === "id" && v.id) existing = await this.a.get(this.table, v.id);
            else {
              const eq = keys.map((k) => [k, v[k]] as [string, unknown]).filter(([, x]) => x != null);
              const found = eq.length === keys.length ? (await this.a.list(this.table, eq)) : [];
              existing = found[0] ?? null;
            }
            if (existing) {
              if (this.ignoreDup) continue;
              const patch = coerce(this.table, { ...v, updated_at: new Date().toISOString() });
              delete patch.id;
              await this.a.patch(this.table, existing.id, patch);
              const nr = { ...existing, ...patch } as Row;
              if (AUDITED.has(this.table)) await this.a.audit?.(this.table, existing.id, "UPDATE", existing, nr);
              out.push(nr); continue;
            }
          }
          const id = v.id ? String(v.id) : this.a.newId(this.table);
          const row = coerce(this.table, withDefaults(this.table, { ...v, id }, uid)) as Row;
          await this.a.create(this.table, id, row);
          if (AUDITED.has(this.table)) await this.a.audit?.(this.table, id, "INSERT", null, row);
          out.push(row);
        }
        if (!this.returning && this.mode === "many") return { data: null, error: null };
        return this.shape(out);
      }
      const rows = await this.fetchRows();
      if (this.action === "update") {
        const patch = coerce(this.table, { ...this.payload, updated_at: new Date().toISOString() });
        delete patch.id; delete patch.org_id;
        const out: Row[] = [];
        for (const r of rows) {
          await this.a.patch(this.table, r.id, patch);
          const nr = { ...r, ...patch } as Row;
          if (AUDITED.has(this.table)) await this.a.audit?.(this.table, r.id, "UPDATE", r, nr);
          out.push(nr);
        }
        return this.returning || this.mode !== "many" ? this.shape(out) : { data: null, error: null };
      }
      for (const r of rows) { await this.a.remove(this.table, r.id); if (AUDITED.has(this.table)) await this.a.audit?.(this.table, r.id, "DELETE", r, null); }
      return { data: null, error: null };
    } catch (e: any) {
      return { data: null, error: { message: friendly(e) } };
    }
  }
}
export function friendly(e: any): string {
  const m = String(e?.message ?? e);
  if (/permission|insufficient/i.test(m)) return "Geen toestemming voor deze actie (bv. een definitieve factuur kan niet meer gewijzigd worden).";
  return m;
}
