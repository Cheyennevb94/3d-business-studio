"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computeTotals, determineVat, type DocInput, type VatCategory, type VatContext, LEGAL_MENTIONS } from "./core/vat";
import { D, r2 } from "./core/money";
import { makeStructuredReference } from "./core/payment-codes";
import type { UblDoc } from "./core/ubl";
import type { Org, Row } from "./types";
import { supabaseBrowser } from "./supabase/client";
import { toast } from "@/components/ui";

export function docInput(doc: Row, lines: Row[]): DocInput {
  return {
    priceMode: doc.price_mode,
    category: (doc.vat_category || "S") as VatCategory,
    forceZero: ["E", "AE", "K", "G", "O"].includes(doc.vat_category),
    lines: lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unit_price, vatRate: l.vat_rate, discountType: l.discount_type, discountValue: l.discount_value })),
    docDiscountType: doc.doc_discount_type,
    docDiscountValue: doc.doc_discount_value,
    shipping: doc.shipping,
    shippingVatRate: doc.shipping_vat_rate && doc.shipping_vat_rate !== "follow" ? doc.shipping_vat_rate : "follow",
    prepaid: doc.prepaid_amount,
  };
}

export function totalsPatch(doc: Row, lines: Row[]) {
  const t = computeTotals(docInput(doc, lines));
  return {
    totals: t,
    patch: {
      total_excl: t.taxExclusive.toFixed(2),
      total_vat: t.vatTotal.toFixed(2),
      total_incl: t.taxInclusive.plus(t.rounding).toFixed(2),
      ...(doc.payable !== undefined
        ? {
            rounding: t.rounding.toFixed(2),
            payable: t.payable.toFixed(2),
            vat_breakdown: t.breakdown.map((b) => ({ rate: b.rate.toFixed(2), category: b.category, taxable: b.taxable.toFixed(2), vat: b.vat.toFixed(2) })),
          }
        : {}),
    },
    lineNets: t.lines.map((l) => l.net.toFixed(2)),
  };
}

export function vatContextFor(org: Org, customer: Row | null, extras: Partial<VatContext> = {}, ossYtd = 0): VatContext {
  return {
    sellerRegime: org.vat_regime,
    sellerCountry: org.country,
    customerType: customer?.type === "business" ? "business" : "private",
    customerCountry: customer?.country || customer?.billing_country || "BE",
    customerVatNumber: customer?.vat_number,
    customerVatValidated: customer?.vat_validated ?? null,
    supplyKind: "goods",
    ossRegistered: org.oss_registered,
    euDistanceSalesYtd: ossYtd,
    rateOverrides: org.vat_rate_overrides,
    ...extras,
  };
}

export function decide(org: Org, customer: Row | null, extras: Partial<VatContext> = {}, ossYtd = 0) {
  return determineVat(vatContextFor(org, customer, extras, ossYtd));
}

/** B2C-afstandsverkopen naar andere EU-landen dit jaar (voor de OSS-drempel). */
export async function euDistanceSalesYtd(orgId: string): Promise<number> {
  const sb = supabaseBrowser();
  const year = new Date().getFullYear();
  const { data } = await sb.from("invoices").select("total_excl, doc_type, customer_snapshot").eq("org_id", orgId)
    .in("doc_type", ["invoice", "final", "deposit", "credit_note"]).neq("status", "draft").gte("issue_date", `${year}-01-01`);
  let s = D(0);
  for (const i of data ?? []) {
    const c = i.customer_snapshot ?? {};
    if (c.type === "business" && c.vat_validated) continue;
    if (!c.country || c.country === "BE") continue;
    const eu = ["AT","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","EL","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE"].includes(c.country);
    if (!eu) continue;
    s = i.doc_type === "credit_note" ? s.minus(D(i.total_excl)) : s.plus(D(i.total_excl));
  }
  return s.toNumber();
}

export function exemptionReasonFor(category: string, legalMention: string | null) {
  if (!["E", "AE", "K", "G", "O"].includes(category)) return null;
  return legalMention || (category === "K" ? LEGAL_MENTIONS.icl : category === "G" ? LEGAL_MENTIONS.export : category === "AE" ? LEGAL_MENTIONS.reverse_eu_services : LEGAL_MENTIONS.franchise);
}

export function ublFromInvoice(inv: Row, lines: Row[], org: Org, pdfBase64?: string | null): UblDoc {
  const s = inv.seller_snapshot ?? org;
  const c = inv.customer_snapshot ?? {};
  const kindMap: Record<string, string> = { invoice: "380", final: "380", deposit: "386", credit_note: "381" };
  return {
    kind: inv.doc_type === "credit_note" ? "credit_note" : "invoice",
    typeCode: kindMap[inv.doc_type] ?? "380",
    number: inv.number ?? "CONCEPT",
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    deliveryDate: inv.delivery_date,
    buyerReference: c.customer_number || inv.number,
    note: [inv.legal_mention, inv.notes].filter(Boolean).join(" | ") || null,
    billingReference: inv.credited_number ? { number: inv.credited_number, issueDate: inv.credited_date } : null,
    supplier: { name: s.name, street: s.street, city: s.city, postalCode: s.postal_code, country: s.country || "BE", vatNumber: s.vat_number, enterpriseNumber: s.enterprise_number, email: s.email, phone: s.phone, endpointId: org.peppol_settings?.endpoint_id || null },
    customer: { name: c.name, street: c.street, city: c.city, postalCode: c.postal_code, country: c.country || "BE", vatNumber: c.vat_number, enterpriseNumber: c.enterprise_number, endpointId: c.peppol_id, email: c.email, contactName: c.contact },
    priceMode: inv.price_mode,
    category: inv.vat_category,
    forceZero: ["E", "AE", "K", "G", "O"].includes(inv.vat_category),
    exemptionReason: inv.exemption_reason || exemptionReasonFor(inv.vat_category, inv.legal_mention),
    lines: lines.map((l, i) => ({ id: i + 1, name: l.name || "Artikel", description: l.description, quantity: l.quantity, unitPrice: l.unit_price, vatRate: l.vat_rate, discountType: l.discount_type, discountValue: l.discount_value })),
    docDiscountType: inv.doc_discount_type,
    docDiscountValue: inv.doc_discount_value,
    shipping: inv.shipping,
    shippingVatRate: inv.shipping_vat_rate && inv.shipping_vat_rate !== "follow" ? inv.shipping_vat_rate : "follow",
    prepaid: inv.prepaid_amount,
    payment: { iban: s.iban, bic: s.bic, reference: inv.structured_reference, accountName: s.name, terms: inv.due_date ? `Te betalen tegen ${inv.due_date}` : null },
    pdfBase64,
  };
}

const LINE_COPY = ["position", "product_id", "name", "description", "image_path", "quantity", "unit", "unit_price", "discount_type", "discount_value", "vat_rate"];
const DOC_COPY = ["customer_id", "customer_snapshot", "price_mode", "vat_category", "vat_decision", "legal_mention", "doc_discount_type", "doc_discount_value", "shipping", "shipping_vat_rate", "intro_text", "notes", "terms"];
const pick = (o: Row, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));

export function dueDateFor(org: Org, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + (org.payment_terms_days ?? 30));
  return d.toISOString().slice(0, 10);
}

async function copyLines(fromTable: string, fromFk: string, fromId: string, toTable: string, toFk: string, toId: string, orgId: string, transform?: (l: Row) => Row) {
  const sb = supabaseBrowser();
  const { data } = await sb.from(fromTable).select("*").eq(fromFk, fromId).order("position");
  const rows = (data ?? []).map((l) => ({ ...pick(l, LINE_COPY), org_id: orgId, [toFk]: toId, ...(transform ? transform(l) : {}) }));
  if (rows.length) {
    const { error } = await sb.from(toTable).insert(rows);
    if (error) throw error;
  }
  return rows;
}

/** Offerte → conceptfactuur zonder opnieuw iets in te vullen. */
export async function quoteToInvoice(quote: Row, org: Org, docType: "invoice" | "deposit" = "invoice") {
  const sb = supabaseBrowser();
  const base = { ...pick(quote, DOC_COPY), org_id: org.id, doc_type: docType, quote_id: quote.id, due_date: dueDateFor(org), template: org.invoice_template, payable: 0, vat_confirmed: false };
  const { data: inv, error } = await sb.from("invoices").insert(base).select().single();
  if (error) { toast.error(error.message); return null; }
  try {
    if (docType === "deposit") {
      const pct = D(quote.deposit_pct || 0);
      const amount = r2(D(quote.total_incl).mul(pct).div(100));
      const factor = D(1).plus(D(org.default_vat_rate).div(100));
      await sb.from("invoice_lines").insert({
        org_id: org.id, invoice_id: inv.id, position: 0, name: `Voorschot ${pct.toString()}% op offerte ${quote.number}`, quantity: 1,
        unit_price: quote.price_mode === "incl" ? amount.toFixed(2) : r2(amount.div(["E","AE","K","G","O"].includes(quote.vat_category) ? 1 : factor)).toFixed(2),
        vat_rate: org.default_vat_rate,
      });
      await sb.from("invoices").update({ shipping: 0, doc_discount_type: null, doc_discount_value: null }).eq("id", inv.id);
    } else {
      await copyLines("quote_lines", "quote_id", quote.id, "invoice_lines", "invoice_id", inv.id, org.id);
      await sb.from("quotes").update({ status: "converted_invoice", invoice_id: inv.id }).eq("id", quote.id);
    }
  } catch (e) { toast.error((e as Error).message); }
  return inv as Row;
}

/**
 * Eindfactuur: kopieert lijnen van de offerte en trekt de voorschotfacturen af als negatieve lijnen
 * (zelfde btw-tarief). Zo wordt btw enkel nog geheven op het saldo: op het voorschot was ze al verschuldigd.
 */
export async function finalInvoiceFromQuote(quote: Row, org: Org) {
  const sb = supabaseBrowser();
  const { data: deposits } = await sb.from("invoices").select("id,number,total_incl,status").eq("quote_id", quote.id).eq("doc_type", "deposit").not("status", "in", "(draft,cancelled,credited)");
  const { data: inv, error } = await sb.from("invoices").insert({
    ...pick(quote, DOC_COPY), org_id: org.id, doc_type: "final", quote_id: quote.id, due_date: dueDateFor(org), template: org.invoice_template, payable: 0,
    prepaid_amount: 0, deposit_invoice_ids: (deposits ?? []).map((d) => d.id),
    notes: [quote.notes, deposits?.length ? `Verrekende voorschotfactuur(en): ${(deposits ?? []).map((d) => d.number).join(", ")}` : null].filter(Boolean).join("\n") || null,
  }).select().single();
  if (error) { toast.error(error.message); return null; }
  await copyLines("quote_lines", "quote_id", quote.id, "invoice_lines", "invoice_id", inv.id, org.id);
  if (deposits?.length) {
    const { data: dl } = await sb.from("invoice_lines").select("*").in("invoice_id", deposits.map((d) => d.id)).order("position");
    const num = new Map(deposits.map((d) => [d.id, d.number]));
    const rows = (dl ?? []).map((l, i) => ({
      org_id: org.id, invoice_id: inv.id, position: 1000 + i, name: `Verrekend voorschot (factuur ${num.get(l.invoice_id)})`,
      quantity: D(l.quantity).neg().toString(), unit_price: l.unit_price, vat_rate: l.vat_rate, discount_type: l.discount_type, discount_value: l.discount_value,
    }));
    if (rows.length) await sb.from("invoice_lines").insert(rows);
  }
  await sb.from("quotes").update({ status: "converted_invoice", invoice_id: inv.id }).eq("id", quote.id);
  return inv as Row;
}

/** Creditnota (volledig of gedeeltelijk) voor een definitieve factuur. */
export async function creditNoteFor(inv: Row, org: Org) {
  const sb = supabaseBrowser();
  const { data: cn, error } = await sb.from("invoices").insert({
    ...pick(inv, DOC_COPY), org_id: org.id, doc_type: "credit_note", credited_invoice_id: inv.id, template: inv.template, payable: 0,
    notes: `Creditnota voor factuur ${inv.number} van ${inv.issue_date}.`, vat_confirmed: true,
  }).select().single();
  if (error) { toast.error(error.message); return null; }
  await copyLines("invoice_lines", "invoice_id", inv.id, "invoice_lines", "invoice_id", cn.id, org.id);
  return cn as Row;
}

export function structuredRefFor(number: string) {
  return makeStructuredReference(number.replace(/\D/g, ""));
}

export function money(v: unknown) { return D(v as never); }
