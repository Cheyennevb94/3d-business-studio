import { D, r2, Decimal } from "@/lib/core/money";
import type { Row } from "@/lib/types";

export type PeriodKind = "day" | "week" | "month" | "quarter" | "year" | "custom";
export interface Period { from: string; to: string; label: string }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Periode rond een referentiedatum (lokale tijd). `to` is inclusief. */
export function periodFor(kind: PeriodKind, ref = new Date(), offset = 0): Period {
  const y = ref.getFullYear(), m = ref.getMonth(), d = ref.getDate();
  if (kind === "day") { const a = new Date(y, m, d + offset); return { from: iso(a), to: iso(a), label: a.toLocaleDateString("nl-BE") }; }
  if (kind === "week") {
    const dow = (ref.getDay() + 6) % 7;
    const a = new Date(y, m, d - dow + offset * 7), b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6);
    return { from: iso(a), to: iso(b), label: `Week van ${a.toLocaleDateString("nl-BE")}` };
  }
  if (kind === "month") { const a = new Date(y, m + offset, 1), b = new Date(a.getFullYear(), a.getMonth() + 1, 0); return { from: iso(a), to: iso(b), label: a.toLocaleDateString("nl-BE", { month: "long", year: "numeric" }) }; }
  if (kind === "quarter") { const q = Math.floor(m / 3) + offset; const a = new Date(y, q * 3, 1), b = new Date(a.getFullYear(), a.getMonth() + 3, 0); return { from: iso(a), to: iso(b), label: `K${Math.floor(a.getMonth() / 3) + 1} ${a.getFullYear()}` }; }
  const a = new Date(y + offset, 0, 1), b = new Date(y + offset, 11, 31);
  return { from: iso(a), to: iso(b), label: String(y + offset) };
}
export const inPeriod = (date: string | null | undefined, p: Period) => !!date && date.slice(0, 10) >= p.from && date.slice(0, 10) <= p.to;

/** Documenten die omzet/btw vormen. Pro-forma en leveringsbonnen zijn geen facturen. */
export const LEGAL_DOC_TYPES = ["invoice", "deposit", "final", "credit_note"];
export const isBooked = (i: Row) => LEGAL_DOC_TYPES.includes(i.doc_type) && !["draft", "cancelled"].includes(i.status);
export const sign = (i: Row) => (i.doc_type === "credit_note" ? -1 : 1);

export interface VatRow { rate: string; category: string; taxable: Decimal; vat: Decimal }
/** Btw-overzicht per tarief/categorie uit de opgeslagen btw-uitsplitsing van definitieve documenten. */
export function vatSummary(invoices: Row[]) {
  const map = new Map<string, VatRow>();
  for (const i of invoices.filter(isBooked)) {
    const s = sign(i);
    const rows: Row[] = Array.isArray(i.vat_breakdown) ? i.vat_breakdown : [];
    for (const b of rows) {
      const cat = b.category ?? i.vat_category ?? "S";
      const rate = String(b.rate ?? "0");
      const k = `${cat}|${rate}`;
      const cur = map.get(k) ?? { rate, category: cat, taxable: D(0), vat: D(0) };
      cur.taxable = cur.taxable.plus(D(b.taxable).mul(s));
      cur.vat = cur.vat.plus(D(b.vat).mul(s));
      map.set(k, cur);
    }
  }
  return [...map.values()].sort((a, b) => a.category.localeCompare(b.category) || D(b.rate).cmp(D(a.rate)));
}

export function salesTotals(invoices: Row[]) {
  let excl = D(0), vat = D(0), incl = D(0), marketplaceVat = D(0);
  for (const i of invoices.filter(isBooked)) {
    const s = sign(i);
    excl = excl.plus(D(i.total_excl).mul(s));
    vat = vat.plus(D(i.total_vat).mul(s));
    incl = incl.plus(D(i.total_incl).mul(s));
    marketplaceVat = marketplaceVat.plus(D(i.marketplace_vat).mul(s));
  }
  return { excl: r2(excl), vat: r2(vat), incl: r2(incl), marketplaceVat: r2(marketplaceVat) };
}

export function expenseTotals(expenses: Row[]) {
  const ok = expenses.filter((e) => e.status !== "draft");
  return {
    excl: r2(ok.reduce((a, e) => a.plus(D(e.amount_excl)), D(0))),
    vat: r2(ok.reduce((a, e) => a.plus(D(e.vat_amount)), D(0))),
    incl: r2(ok.reduce((a, e) => a.plus(D(e.amount_incl)), D(0))),
  };
}

/** Kostprijs van verkochte goederen op basis van de kostprijs per factuurlijn (indien gekend). */
export function costOfSales(lines: Row[], invoicesById: Map<string, Row>) {
  let c = D(0), known = 0, unknown = 0;
  for (const l of lines) {
    const inv = invoicesById.get(l.invoice_id);
    if (!inv || !isBooked(inv)) continue;
    if (l.cost_price == null) { unknown++; continue; }
    known++;
    c = c.plus(D(l.cost_price).mul(D(l.quantity)).mul(sign(inv)));
  }
  return { cost: r2(c), known, unknown };
}

export const outstanding = (i: Row) => D(i.payable).minus(D(i.amount_paid));
export const isOpen = (i: Row) => i.doc_type !== "credit_note" && LEGAL_DOC_TYPES.includes(i.doc_type) && ["final", "sent", "partially_paid"].includes(i.status) && outstanding(i).gt(0);
export const isOverdue = (i: Row, today = iso(new Date())) => isOpen(i) && !!i.due_date && i.due_date < today;

export function toCsv(rows: (string | number | null | undefined)[][], sep = ";") {
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[";\n\r]/.test(s) || s.includes(sep) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + rows.map((r) => r.map(esc).join(sep)).join("\r\n");
}

/**
 * Indicatieve toewijzing aan de roosters van de Belgische periodieke btw-aangifte.
 * Bedoeld als hulp voor je boekhouder, niet als officiële aangifte.
 */
export interface VatGrid { code: string; label: string; amount: Decimal }
export function vatReturn(invoices: Row[], expenses: Row[]) {
  const g = new Map<string, Decimal>();
  const add = (k: string, v: Decimal.Value) => g.set(k, (g.get(k) ?? D(0)).plus(D(v)));
  const oss = new Map<string, { taxable: Decimal; vat: Decimal }>();
  const notInReturn: Row[] = [];
  for (const i of invoices.filter(isBooked)) {
    const cn = i.doc_type === "credit_note";
    const sc = i.vat_decision?.scenario as string | undefined;
    const rows: Row[] = Array.isArray(i.vat_breakdown) ? i.vat_breakdown : [];
    if (sc === "franchise" || sc === "art44" || i.vat_category === "E") { notInReturn.push(i); continue; }
    if (sc === "eu_b2c_oss") {
      const cc = i.vat_decision?.rateCountry ?? "EU";
      const cur = oss.get(cc) ?? { taxable: D(0), vat: D(0) };
      for (const b of rows) { cur.taxable = cur.taxable.plus(D(b.taxable).mul(sign(i))); cur.vat = cur.vat.plus(D(b.vat).mul(sign(i))); }
      oss.set(cc, cur); continue;
    }
    for (const b of rows) {
      const cat = b.category ?? i.vat_category; const rate = Number(b.rate);
      let grid = "00";
      if (cat === "K") grid = "46";
      else if (cat === "AE") grid = sc === "eu_b2b_services" ? "44" : "45";
      else if (cat === "G" || cat === "O") grid = "47";
      else if (cat === "S" && rate === 21) grid = "03";
      else if (cat === "S" && rate === 12) grid = "02";
      else if (cat === "S" && rate === 6) grid = "01";
      if (cn) { add(["44", "46"].includes(grid) ? "48" : "49", b.taxable); if (D(b.vat).gt(0)) add("64", b.vat); }
      else { add(grid, b.taxable); if (D(b.vat).gt(0)) add("54", b.vat); }
    }
  }
  for (const e of expenses.filter((x) => x.status !== "draft")) {
    add(e.category === "printers" ? "83" : ["filament", "packaging", "stl"].includes(e.category) ? "81" : "82", e.amount_excl);
    add("59", e.vat_amount);
  }
  const LABELS: Record<string, string> = {
    "00": "Handelingen aan 0% / bijzondere regeling", "01": "Handelingen aan 6%", "02": "Handelingen aan 12%", "03": "Handelingen aan 21%",
    "44": "Diensten aan EU-btw-plichtigen (verlegging)", "45": "Handelingen met btw verschuldigd door medecontractant", "46": "Intracommunautaire leveringen",
    "47": "Andere vrijgestelde handelingen / uitvoer", "48": "Creditnota's m.b.t. 44 en 46", "49": "Andere creditnota's",
    "54": "Verschuldigde btw op handelingen 01-03", "64": "Btw te regulariseren (ontvangen creditnota's / verleende creditnota's)",
    "81": "Aankopen handelsgoederen, grond- en hulpstoffen", "82": "Aankopen diensten en diverse goederen", "83": "Aankopen bedrijfsmiddelen (investeringen)", "59": "Aftrekbare btw",
  };
  const order = ["00", "01", "02", "03", "44", "45", "46", "47", "48", "49", "54", "64", "81", "82", "83", "59"];
  const grids: VatGrid[] = order.filter((k) => g.has(k)).map((k) => ({ code: k, label: LABELS[k], amount: r2(g.get(k)!) }));
  const due = r2((g.get("54") ?? D(0)).minus(g.get("64") ?? D(0)));
  const deductible = r2(g.get("59") ?? D(0));
  return { grids, due, deductible, balance: due.minus(deductible), oss: [...oss.entries()].map(([country, v]) => ({ country, taxable: r2(v.taxable), vat: r2(v.vat) })), notInReturn };
}
