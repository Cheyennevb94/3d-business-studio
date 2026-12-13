"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from "react";
import QRCode from "qrcode";
import { epcPayload, isValidIBAN } from "../core/payment-codes";
import { computeTotals } from "../core/vat";
import { docInput } from "../documents";
import { signedUrl } from "../data";
import type { Org } from "../types";
import type { PdfProps } from "./document-pdf";
import { paymentRef } from "../core/payment-codes";

async function toDataUrl(url: string | null) {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
  } catch { return null; }
}

export async function renderDocPdf(opts: { kind: PdfProps["kind"]; doc: any; lines: any[]; org: Org; creditedNumber?: string | null; reminderText?: string | null }): Promise<Blob> {
  const [{ pdf }, { DocumentPdf }] = await Promise.all([import("@react-pdf/renderer"), import("./document-pdf")]);
  const seller = opts.doc.seller_snapshot ?? opts.org;
  const customer = opts.doc.customer_snapshot ?? {};
  const totals = computeTotals(docInput(opts.doc, opts.lines));
  const logoUrl = await toDataUrl(await signedUrl(seller.logo_path));
  let qrDataUrl: string | null = null;
  const due = totals.payable.minus(opts.kind === "reminder" ? Number(opts.doc.amount_paid ?? 0) : 0);
  if (["invoice", "deposit", "final", "proforma", "reminder"].includes(opts.kind) && seller.iban && isValidIBAN(seller.iban) && due.gt(0)
    // QR-code (EPC/SEPA) enkel voor Belgische klanten, net als de gestructureerde mededeling
    && String(customer.country || "BE").toUpperCase() === "BE") {
    qrDataUrl = await QRCode.toDataURL(epcPayload({ name: seller.name, iban: seller.iban, bic: seller.bic, amount: due, reference: paymentRef(opts.doc), text: opts.doc.number }), { errorCorrectionLevel: "M", margin: 1, width: 300 });
  }
  const lang = (customer.language as PdfProps["lang"]) || "nl";
  const el = createElement(DocumentPdf, {
    kind: opts.kind, template: (opts.doc.template || opts.org.invoice_template || "modern") as PdfProps["template"], lang, doc: opts.doc, lines: opts.lines,
    seller, customer, totals, logoUrl, qrDataUrl, brand: seller.brand_primary || opts.org.brand_primary, accent: seller.brand_accent || opts.org.brand_accent,
    creditedNumber: opts.creditedNumber, reminderText: opts.reminderText,
  });
  return await pdf(el as any).toBlob();
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
