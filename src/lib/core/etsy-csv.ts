/* eslint-disable @typescript-eslint/no-explicit-any */
/** Parser voor Etsy-CSV-exports (Shop Manager → Instellingen → Opties → Gegevens downloaden). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x !== "")) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x !== "")) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const num = (s: string | undefined) => { if (!s) return 0; const n = Number(s.replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const m = (v: number) => ({ amount: Math.round(v * 100), divisor: 100, currency_code: "EUR" });
const pick = (r: Record<string, string>, ...keys: string[]) => { for (const k of keys) if (r[k] != null && r[k] !== "") return r[k]; return ""; };
function date(s: string): number | null {
  const a = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (a) { const y = a[3].length === 2 ? 2000 + Number(a[3]) : Number(a[3]); return Math.floor(Date.UTC(y, Number(a[1]) - 1, Number(a[2])) / 1000); }
  const d = Date.parse(s); return Number.isFinite(d) ? Math.floor(d / 1000) : null;
}

/**
 * Zet "Sold Order Items" (per artikel) of "Sold Orders" (per bestelling) om naar receipt-objecten
 * in dezelfde vorm als de API, zodat dezelfde import (met ontdubbeling) gebruikt wordt.
 */
export function etsyCsvToReceipts(rows: Record<string, string>[], countryToIso: (name: string) => string | null) {
  const byOrder = new Map<string, any>();
  const isItems = rows.length > 0 && ("Item Name" in rows[0] || "Listing ID" in rows[0]);
  for (const r of rows) {
    const id = pick(r, "Order ID", "Order Id");
    if (!id) continue;
    let rec = byOrder.get(id);
    if (!rec) {
      const country = pick(r, "Ship Country", "Delivery Country");
      rec = {
        receipt_id: id, name: pick(r, "Ship Name", "Full Name", "Delivery Name", "Buyer") || "Etsy-klant", buyer_user_id: pick(r, "Buyer User ID") || null,
        first_line: pick(r, "Ship Address1", "Street 1", "Delivery Address1"), second_line: pick(r, "Ship Address2", "Street 2", "Delivery Address2"),
        city: pick(r, "Ship City", "Delivery City"), zip: pick(r, "Ship Zipcode", "Delivery Zipcode"), country_iso: countryToIso(country) ?? "BE",
        created_timestamp: date(pick(r, "Sale Date")), is_paid: true, is_shipped: !!pick(r, "Date Shipped", "Date Posted"),
        status: pick(r, "Status") || "paid", transactions: [] as any[], shipments: [],
        total_shipping_cost: m(num(pick(r, "Shipping", "Delivery"))), discount_amt: m(num(pick(r, "Discount Amount"))),
        total_vat_cost: m(num(pick(r, "VAT Paid by Buyer"))), total_tax_cost: m(num(pick(r, "Sales Tax"))),
        grandtotal: m(num(pick(r, "Order Total", "Adjusted Order Total"))),
      };
      byOrder.set(id, rec);
    }
    if (isItems) {
      const qty = num(pick(r, "Quantity")) || 1;
      rec.transactions.push({ transaction_id: pick(r, "Transaction ID"), listing_id: pick(r, "Listing ID") || null, title: pick(r, "Item Name"), quantity: qty, price: m(num(pick(r, "Price"))), variations: pick(r, "Variations") ? [{ formatted_name: "Variatie", formatted_value: pick(r, "Variations") }] : [] });
      if (!pick(r, "Order Total")) rec.grandtotal = m(rec.grandtotal.amount / 100 + num(pick(r, "Price")) * qty);
    } else if (!rec.transactions.length) {
      rec.transactions.push({ title: `Etsy-bestelling ${id} (${pick(r, "Number of Items") || "?"} artikel(en))`, quantity: 1, price: m(num(pick(r, "Order Value"))) });
    }
  }
  return [...byOrder.values()];
}
