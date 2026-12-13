/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { createHash } from "node:crypto";
import { adminDb, HttpError } from "./server";
import { coerce, withDefaults } from "./query";
import { makeStructuredReference } from "@/lib/core/payment-codes";

/** Serverlogica die vroeger in de databank zat: transacties met de Admin SDK. */
const fs = () => adminDb();
const now = () => new Date().toISOString();
const todayStr = () => new Date().toISOString().slice(0, 10);
type Tx = FirebaseFirestore.Transaction;

async function auditTx(tx: Tx, org: string, table: string, id: string, action: string, uid: string | null, oldRow: any, newRow: any) {
  const ref = fs().collection("audit_log").doc();
  tx.set(ref, { id: ref.id, org_id: org, table_name: table, record_id: id, action, changed_by: uid, changed_at: now(), old_data: oldRow ?? null, new_data: newRow ?? null });
}

export function formatNumber(series: string, v: number, y: number, demo: boolean) {
  const p = demo ? "DEMO-" : "";
  const n4 = String(v).padStart(4, "0");
  switch (series) {
    case "F": return `${p}${y}-${n4}`;
    case "CN": return `${p}CN${y}-${n4}`;
    case "PF": return `${p}PF${y}-${n4}`;
    case "LB": return `${p}LB${y}-${n4}`;
    case "Q": return `${p}OF${y}-${n4}`;
    case "O": return `${p}B${y}-${n4}`;
    case "K": return `${p}K${String(v).padStart(5, "0")}`;
    default: return `${p}${series}${y}-${n4}`;
  }
}
/** Leest en verhoogt een teller binnen een transactie. Alle reads moeten vóór writes gebeuren: geef daarom eerst `prepare` en daarna `commit`. */
function seqRef(org: string, series: string, y: number) { return fs().collection("number_sequences").doc(`${org}_${series}_${y}`); }

export async function nextNumber(org: string, series: string, year?: number) {
  if (!/^[A-Z]{1,3}$/.test(series)) throw new HttpError(400, "Ongeldige reeks");
  const y = year ?? new Date().getFullYear();
  return fs().runTransaction(async (tx) => {
    const [s, o] = await Promise.all([tx.get(seqRef(org, series, y)), tx.get(fs().collection("organizations").doc(org))]);
    const v = s.exists ? Number(s.data()!.next_value) : 1;
    tx.set(seqRef(org, series, y), { org_id: org, series, year: y, next_value: v + 1 });
    return formatNumber(series, v, y, !!o.data()?.is_demo);
  });
}

const seriesOf = (t: string) => (t === "credit_note" ? "CN" : t === "proforma" ? "PF" : t === "delivery_note" ? "LB" : "F");

export async function finalizeInvoice(org: string, id: string, uid: string) {
  return fs().runTransaction(async (tx) => {
    const invRef = fs().collection("invoices").doc(id);
    const invS = await tx.get(invRef);
    if (!invS.exists || invS.data()!.org_id !== org) throw new HttpError(404, "Factuur niet gevonden");
    const inv = invS.data()!;
    if (inv.status !== "draft") throw new HttpError(400, "Document is al definitief.");
    const lines = await tx.get(fs().collection("invoice_lines").where("org_id", "==", org).where("invoice_id", "==", id));
    if (lines.empty) throw new HttpError(400, "Voeg minstens één lijn toe.");
    if (!inv.customer_snapshot) throw new HttpError(400, "Kies een klant.");
    if (inv.vat_decision?.needsConfirmation && !inv.vat_confirmed) throw new HttpError(400, "Bevestig eerst de btw-behandeling (bijzondere situatie).");
    const orgS = await tx.get(fs().collection("organizations").doc(org));
    const o = orgS.data()!;
    if (["invoice", "deposit", "final", "credit_note"].includes(inv.doc_type)) {
      if (!o.street || !o.city) throw new HttpError(400, "Vul eerst je bedrijfsadres in bij Instellingen.");
    }
    const series = seriesOf(inv.doc_type);
    const y = Number(String(inv.issue_date).slice(0, 4));
    const all = await tx.get(fs().collection("invoices").where("org_id", "==", org));
    const last = all.docs.map((d) => d.data()).filter((d) => d.status !== "draft" && d.number && seriesOf(d.doc_type) === series).map((d) => String(d.issue_date)).sort().pop();
    if (last && String(inv.issue_date) < last && (series === "F" || series === "CN")) throw new HttpError(400, `De datum (${inv.issue_date}) ligt vóór je laatste definitieve document (${last}). Nummers moeten chronologisch zijn.`);
    const sref = seqRef(org, series, y);
    const s = await tx.get(sref);
    let credited: FirebaseFirestore.DocumentSnapshot | null = null;
    if (inv.credited_invoice_id) credited = await tx.get(fs().collection("invoices").doc(inv.credited_invoice_id));
    // --- schrijven
    const v = s.exists ? Number(s.data()!.next_value) : 1;
    tx.set(sref, { org_id: org, series, year: y, next_value: v + 1 });
    const num = formatNumber(series, v, y, !!o.is_demo);
    const patch = {
      number: num, status: "final", finalized_at: now(), finalized_by: uid, updated_at: now(),
      structured_reference: ["invoice", "deposit", "final", "proforma"].includes(inv.doc_type) ? makeStructuredReference(num.replace(/\D/g, "").slice(-10)) : null,
      seller_snapshot: Object.fromEntries(["name", "owner_name", "street", "postal_code", "city", "country", "enterprise_number", "vat_number", "vat_regime", "phone", "email", "website", "iban", "bic", "logo_path", "brand_primary", "brand_accent", "terms_conditions"].map((k) => [k, o[k] ?? null])),
    };
    tx.update(invRef, patch);
    await auditTx(tx, org, "invoices", id, "FINALIZE", uid, { status: "draft" }, { status: "final", number: num });
    if (credited?.exists && credited.data()!.status !== "draft") {
      const sumCn = all.docs.map((d) => ({ ...d.data(), id: d.id })).filter((d: any) => d.credited_invoice_id === inv.credited_invoice_id && d.status !== "draft").reduce((a, d: any) => a + Number(d.total_incl || 0), 0) + Number(inv.total_incl || 0);
      if (sumCn >= Number(credited.data()!.total_incl || 0)) tx.update(credited.ref, { status: "credited", updated_at: now() });
    }
    return { ...inv, ...patch, id };
  });
}

function paidStatus(inv: any, paid: number) {
  if (["draft", "cancelled", "credited"].includes(inv.status)) return inv.status;
  const payable = Number(inv.payable || 0);
  return paid >= payable && payable > 0 ? "paid" : paid > 0 ? "partially_paid" : inv.sent_at ? "sent" : "final";
}
/** Betaling toevoegen of verwijderen en de factuurstatus herberekenen (atomair). */
export async function changePayment(org: string, uid: string | null, op: { add?: Record<string, any>; removeId?: string }) {
  return fs().runTransaction(async (tx) => {
    let invoiceId: string | null = op.add?.invoice_id ?? null;
    let removed: any = null;
    if (op.removeId) {
      const ps = await tx.get(fs().collection("payments").doc(op.removeId));
      if (!ps.exists || ps.data()!.org_id !== org) throw new HttpError(404, "Betaling niet gevonden");
      removed = ps.data(); invoiceId = removed.invoice_id;
      if (removed.confirmed_by === "provider") throw new HttpError(400, "Door een provider bevestigde betalingen kan je niet verwijderen.");
    }
    let inv: any = null; let invRef: FirebaseFirestore.DocumentReference | null = null; let existing: FirebaseFirestore.QuerySnapshot | null = null;
    if (invoiceId) {
      invRef = fs().collection("invoices").doc(invoiceId);
      const s = await tx.get(invRef);
      if (!s.exists || s.data()!.org_id !== org) throw new HttpError(404, "Factuur niet gevonden");
      inv = s.data();
      existing = await tx.get(fs().collection("payments").where("org_id", "==", org).where("invoice_id", "==", invoiceId));
    }
    if (op.add?.provider_payment_id && existing?.docs.some((d) => d.data().provider === op.add!.provider && d.data().provider_payment_id === op.add!.provider_payment_id)) return { duplicate: true };
    let paid = (existing?.docs ?? []).filter((d) => d.id !== op.removeId).reduce((a, d) => a + Number(d.data().amount || 0), 0);
    let newRow: any = null;
    if (op.add) {
      const ref = fs().collection("payments").doc();
      newRow = coerce("payments", withDefaults("payments", { ...op.add, id: ref.id, org_id: org }, uid));
      tx.set(ref, newRow);
      paid += Number(newRow.amount || 0);
      await auditTx(tx, org, "payments", ref.id, "INSERT", uid, null, newRow);
    }
    if (op.removeId) { tx.delete(fs().collection("payments").doc(op.removeId)); await auditTx(tx, org, "payments", op.removeId, "DELETE", uid, removed, null); }
    if (invRef && inv) tx.update(invRef, { amount_paid: Math.round(paid * 100) / 100, status: paidStatus(inv, paid), updated_at: now() });
    return newRow ?? { ok: true };
  });
}

/** Printopdracht van status veranderen; bij 'done' filament aftrekken (indien ingeschakeld) en printuren optellen. */
export async function setPrintJobStatus(org: string, id: string, status: string) {
  if (!["planned", "printing", "done", "failed", "cancelled"].includes(status)) throw new HttpError(400, "Ongeldige status");
  return fs().runTransaction(async (tx) => {
    const ref = fs().collection("print_jobs").doc(id);
    const s = await tx.get(ref);
    if (!s.exists || s.data()!.org_id !== org) throw new HttpError(404, "Printopdracht niet gevonden");
    const j = s.data()!;
    const patch: Record<string, any> = { status, updated_at: now() };
    if (status === "done" && j.status !== "done") {
      const o = (await tx.get(fs().collection("organizations").doc(org))).data()!;
      const deduct = o.automations?.auto_stock_on_print !== false && !j.stock_deducted;
      const usage: { spool_id: string; grams: number }[] = (j.filament_usage ?? []).filter((u: any) => u.spool_id);
      const spools = deduct ? await Promise.all(usage.map((u) => tx.get(fs().collection("filament_spools").doc(u.spool_id)))) : [];
      const pr = j.printer_id && Number(j.minutes) > 0 ? await tx.get(fs().collection("printers").doc(j.printer_id)) : null;
      spools.forEach((sp, i) => { if (sp.exists && sp.data()!.org_id === org) tx.update(sp.ref, { remaining_g: Math.max(0, Number(sp.data()!.remaining_g || 0) - Number(usage[i].grams || 0)), updated_at: now() }); });
      if (deduct) patch.stock_deducted = true;
      if (pr?.exists && pr.data()!.org_id === org) tx.update(pr.ref, { total_print_hours: Math.round((Number(pr.data()!.total_print_hours || 0) + Number(j.minutes) / 60) * 100) / 100, updated_at: now() });
      patch.completed_at = j.completed_at ?? now();
    }
    tx.update(ref, patch);
    return { ...j, ...patch, id };
  });
}

export async function createOrganization(uid: string, name: string, demo: boolean) {
  const b = fs().batch();
  const oref = fs().collection("organizations").doc();
  const org = coerce("organizations", withDefaults("organizations", {
    id: oref.id, name: String(name).slice(0, 200), is_demo: !!demo,
    calc_defaults: { kwh_price: 0.3, hourly_rate: 30, failure_rate_pct: 5, platform_fee_pct: 6.5, payment_fee_pct: 4, payment_fee_fixed: 0.3, listing_fee: 0.19, target_margin_pct: 40, packaging: 0.5 },
  }, uid));
  b.set(oref, org);
  b.set(fs().collection("memberships").doc(`${oref.id}_${uid}`), { id: `${oref.id}_${uid}`, org_id: oref.id, user_id: uid, role: "owner", created_at: now(), updated_at: now() });
  const printers = [["Bambu Lab X2D – printer 1", "Bambu Lab", "X2D", 6000, 1, "#0ea5e9"], ["Bambu Lab X2D – printer 2", "Bambu Lab", "X2D", 6000, 2, "#6366f1"], ["Bambu Lab A1", "Bambu Lab", "A1", 5000, 3, "#22c55e"], ["Bambu Lab H3C", "Bambu Lab", "H3C", 6000, 4, "#f97316"], ["Snapmaker U1", "Snapmaker", "U1", 5000, 5, "#ec4899"]] as const;
  for (const [n, brand, model, life, sort, color] of printers) {
    const r = fs().collection("printers").doc();
    b.set(r, coerce("printers", withDefaults("printers", { id: r.id, org_id: oref.id, name: n, brand, model, power_w: 0, lifetime_hours: life, sort, color }, uid)));
  }
  b.set(fs().collection("user_prefs").doc(uid), { id: uid, user_id: uid, active_org_id: oref.id, updated_at: now() }, { merge: true });
  await b.commit();
  return oref.id;
}

export async function anonymizeCustomer(org: string, id: string) {
  const ref = fs().collection("customers").doc(id);
  const s = await ref.get();
  if (!s.exists || s.data()!.org_id !== org) throw new HttpError(404, "Klant niet gevonden");
  const c = s.data()!;
  await ref.update({ first_name: null, last_name: "Geanonimiseerd", company_name: c.type === "business" ? c.company_name : null, email: null, phone: null, billing_street: null, shipping_street: null, shipping_postal_code: null, shipping_city: null, notes: null, etsy_buyer_id: null, anonymized_at: now(), archived: true, updated_at: now() });
}

function addInterval(d: string, iv: string) {
  const x = new Date(d + "T00:00:00Z");
  if (iv === "weekly") x.setUTCDate(x.getUTCDate() + 7);
  else if (iv === "monthly") x.setUTCMonth(x.getUTCMonth() + 1);
  else if (iv === "quarterly") x.setUTCMonth(x.getUTCMonth() + 3);
  else x.setUTCFullYear(x.getUTCFullYear() + 1);
  return x.toISOString().slice(0, 10);
}
export async function generateRecurring(org: string, uid: string) {
  const o = (await fs().collection("organizations").doc(org).get()).data();
  if (!o || o.automations?.recurring_invoices === false) return 0;
  const due = (await fs().collection("recurring_invoices").where("org_id", "==", org).get()).docs.filter((d) => { const r = d.data(); return r.active && r.next_date <= todayStr() && (!r.end_date || r.next_date <= r.end_date); });
  let n = 0;
  for (const d0 of due) for (let k = 0; k < 12; k++) { // ingehaalde periodes (max. 12 per keer)
    const d = d0;
    const made = await fs().runTransaction(async (tx) => {
      const s = await tx.get(d.ref); const r = s.data()!;
      if (!r.active || r.next_date > todayStr()) return false; // al door een ander toestel verwerkt
      const t = r.template ?? {};
      const iref = fs().collection("invoices").doc();
      const due2 = new Date(); due2.setDate(due2.getDate() + Number(o.payment_terms_days ?? 30));
      tx.set(iref, coerce("invoices", withDefaults("invoices", {
        id: iref.id, org_id: org, doc_type: "invoice", status: "draft", issue_date: todayStr(), due_date: due2.toISOString().slice(0, 10), customer_id: r.customer_id ?? null,
        customer_snapshot: t.customer_snapshot ?? null, price_mode: t.price_mode ?? "excl", vat_category: t.vat_category ?? "S", vat_decision: t.vat_decision ?? null, legal_mention: t.legal_mention ?? null,
        doc_discount_type: t.doc_discount_type ?? null, doc_discount_value: t.doc_discount_value ?? null, shipping: t.shipping ?? 0, notes: t.notes ?? null, terms: t.terms ?? null, intro_text: t.intro_text ?? null,
        template: o.invoice_template ?? null, recurring_id: d.id, vat_confirmed: false, source: "recurring",
      }, uid)));
      (t.lines ?? []).forEach((l: any, i: number) => {
        const lref = fs().collection("invoice_lines").doc();
        tx.set(lref, coerce("invoice_lines", withDefaults("invoice_lines", { id: lref.id, org_id: org, invoice_id: iref.id, position: i, product_id: l.product_id ?? null, name: l.name ?? "", description: l.description ?? null, quantity: l.quantity ?? 1, unit: l.unit ?? "stuk", unit_price: l.unit_price ?? 0, discount_type: l.discount_type ?? null, discount_value: l.discount_value ?? null, vat_rate: l.vat_rate ?? 21, cost_price: l.cost_price ?? null }, uid)));
      });
      tx.update(d.ref, { next_date: addInterval(r.next_date, r.interval), last_generated_at: now(), updated_at: now() });
      return true;
    });
    if (!made) break;
    n++;
  }
  return n;
}

// ---------- publieke offerte (zonder aanmelding, via geheim token)
async function quoteByToken(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const s = await fs().collection("quotes").where("public_token", "==", token).limit(1).get();
  return s.empty ? null : s.docs[0];
}
export async function getPublicQuote(token: string) {
  const d = await quoteByToken(token);
  if (!d) return null;
  let q = d.data();
  if (q.status === "draft") return null;
  const patch: Record<string, any> = {};
  if (!q.viewed_at) { patch.viewed_at = now(); if (q.status === "sent") patch.status = "viewed"; }
  if (q.valid_until && q.valid_until < todayStr() && ["sent", "viewed"].includes(patch.status ?? q.status)) patch.status = "expired";
  if (Object.keys(patch).length) { await d.ref.update({ ...patch, updated_at: now() }); q = { ...q, ...patch }; }
  const org = (await fs().collection("organizations").doc(q.org_id).get()).data()!;
  const lines = (await fs().collection("quote_lines").where("org_id", "==", q.org_id).where("quote_id", "==", d.id).get()).docs.map((x) => x.data()).sort((a, b) => Number(a.position) - Number(b.position))
    .map((l) => ({ name: l.name, description: l.description, quantity: l.quantity, unit_price: l.unit_price, discount_type: l.discount_type, discount_value: l.discount_value, vat_rate: l.vat_rate }));
  return {
    number: q.number, status: q.status, issue_date: q.issue_date, valid_until: q.valid_until, customer: q.customer_snapshot, price_mode: q.price_mode, vat_category: q.vat_category, legal_mention: q.legal_mention,
    doc_discount_type: q.doc_discount_type, doc_discount_value: q.doc_discount_value, shipping: q.shipping, shipping_vat_rate: q.shipping_vat_rate, deposit_pct: q.deposit_pct, intro_text: q.intro_text, notes: q.notes,
    terms: q.terms ?? org.terms_conditions, total_excl: q.total_excl, total_vat: q.total_vat, total_incl: q.total_incl, accepted_at: q.accepted_at, accepted_name: q.accepted_name, rejected_at: q.rejected_at, lines,
    seller: { name: org.name, street: org.street, postal_code: org.postal_code, city: org.city, country: org.country, vat_number: org.vat_number, email: org.email, phone: org.phone, brand_primary: org.brand_primary, logo_path: org.logo_path },
  };
}
export async function respondPublicQuote(token: string, accept: boolean, name: string, reason?: string | null) {
  const d = await quoteByToken(token);
  if (!d) throw new HttpError(404, "Offerte niet gevonden");
  const q = d.data();
  if (!["sent", "viewed"].includes(q.status)) throw new HttpError(400, `Deze offerte kan niet meer beantwoord worden (status: ${q.status}).`);
  if (q.valid_until && q.valid_until < todayStr()) { await d.ref.update({ status: "expired", updated_at: now() }); throw new HttpError(400, "Deze offerte is verlopen."); }
  if (!String(name ?? "").trim()) throw new HttpError(400, "Vul je naam in.");
  if (accept) await d.ref.update({ status: "accepted", accepted_at: now(), accepted_name: String(name).slice(0, 200), updated_at: now() });
  else await d.ref.update({ status: "rejected", rejected_at: now(), accepted_name: String(name).slice(0, 200), rejected_reason: reason ? String(reason).slice(0, 2000) : null, updated_at: now() });
  return accept ? "accepted" : "rejected";
}

// ---------- webhooks (beveiligd met een geheim token per koppeling)
export async function webhookIntegration(org: string, provider: string, token: string) {
  if (!org || !token) throw new HttpError(401, "Ongeldig token");
  const s = await fs().collection("integrations").where("org_id", "==", org).where("provider", "==", provider).limit(1).get();
  const i = s.docs[0]?.data();
  if (!i || !i.config?.webhook_token || i.config.webhook_token !== token) throw new HttpError(401, "Ongeldig token");
  return { ...i, id: s.docs[0].id } as any;
}
export async function webhookRecordPayment(org: string, invoiceId: string, amount: number, provider: string, providerId: string, method: string) {
  const inv = await fs().collection("invoices").doc(invoiceId).get();
  if (!inv.exists || inv.data()!.org_id !== org || inv.data()!.status === "draft") throw new HttpError(400, "Factuur ongeldig");
  await changePayment(org, null, { add: { invoice_id: invoiceId, amount, method, provider, provider_payment_id: providerId, confirmed_by: "provider", reference: providerId } });
  await setRequestStatus(org, providerId, "paid");
}
export async function setRequestStatus(org: string, providerId: string, status: string) {
  const s = await fs().collection("payment_requests").where("org_id", "==", org).where("provider_id", "==", providerId).get();
  await Promise.all(s.docs.map((d) => d.ref.update({ status, updated_at: now() })));
}
export async function webhookPeppolStatus(org: string, messageId: string, status: string, detail: string) {
  const s = await fs().collection("peppol_messages").where("org_id", "==", org).where("provider_message_id", "==", messageId).get();
  for (const d of s.docs) {
    await d.ref.update({ status, detail: String(detail ?? "").slice(0, 2000), updated_at: now() });
    const inv = d.data().invoice_id;
    if (inv) await fs().collection("invoices").doc(inv).update({ peppol_status: status, updated_at: now() });
  }
}
export async function webhookPeppolInbound(org: string, messageId: string, sender: string, parsed: any) {
  const ex = await fs().collection("inbound_documents").where("org_id", "==", org).where("provider_message_id", "==", messageId).limit(1).get();
  if (!ex.empty) return ex.docs[0].id;
  const ref = fs().collection("inbound_documents").doc();
  await ref.set(coerce("inbound_documents", withDefaults("inbound_documents", {
    id: ref.id, org_id: org, source: "peppol", sender_id: sender, sender_name: parsed.supplierName ?? null, number: parsed.number ?? null, issue_date: parsed.issueDate || null, due_date: parsed.dueDate || null,
    total_incl: parsed.payable ?? null, xml_path: null, parsed, provider_message_id: messageId,
  }, null)));
  return ref.id;
}

/**
 * Archiefkopie (PDF/UBL) in Firestore bewaren zolang Firebase Storage niet actief is.
 * Enkel voor definitieve documenten; een bestaande archiefkopie wordt nooit overschreven.
 */
const ARCHIVE_MAX_B64 = 950_000;
export async function archiveFile(org: string, invoiceId: string, kind: "pdf" | "ubl", b64: string) {
  if (kind !== "pdf" && kind !== "ubl") throw new HttpError(400, "Ongeldig bestandstype");
  if (typeof b64 !== "string" || !b64 || b64.length > ARCHIVE_MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw new HttpError(400, "Bestand te groot of ongeldig voor de archiefkopie.");
  const invRef = fs().collection("invoices").doc(invoiceId);
  const id = `${invoiceId}_${kind}`;
  const field = kind === "pdf" ? "pdf_path" : "ubl_path";
  return fs().runTransaction(async (tx) => {
    const s = await tx.get(invRef);
    if (!s.exists || s.data()!.org_id !== org) throw new HttpError(404, "Niet gevonden");
    const inv = s.data()!;
    if (inv.status === "draft") throw new HttpError(400, "Alleen definitieve documenten worden gearchiveerd.");
    if (inv[field]) return inv[field] as string;
    const sha256 = createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex");
    tx.set(fs().collection("archived_files").doc(id), {
      id, org_id: org, invoice_id: invoiceId, kind, mime: kind === "pdf" ? "application/pdf" : "application/xml",
      data: b64, sha256, size: Math.floor(b64.length * 0.75), created_at: now(),
    });
    tx.update(invRef, { [field]: `fs:${id}`, updated_at: now() });
    return `fs:${id}`;
  });
}
export async function getArchivedFile(id: string) {
  const s = await fs().collection("archived_files").doc(id).get();
  if (!s.exists) throw new HttpError(404, "Niet gevonden");
  const d = s.data()!;
  return { org_id: d.org_id as string, mime: d.mime as string, data: (d.data ?? null) as string | null, chunks: (d.chunks ?? 0) as number, name: (d.name ?? null) as string | null, sha256: (d.sha256 ?? null) as string | null };
}

/**
 * Gewone bestanden (foto's, bonnetjes, STL/3MF, inkomende e-facturen) in Firestore, in stukken van max. 700 kB.
 * Zo werkt alles binnen het gratis Spark-plan, zonder Firebase Storage.
 */
export const FILE_MAX_BYTES = 20_000_000;
const CHUNK_MAX_B64 = 950_000;
export async function fileStart(org: string, name: string, mime: string, size: number, chunks: number) {
  if (!Number.isFinite(size) || size <= 0 || size > FILE_MAX_BYTES) throw new HttpError(400, "Bestand is te groot (max. 20 MB).");
  if (!Number.isInteger(chunks) || chunks < 1 || chunks > 40) throw new HttpError(400, "Ongeldig aantal delen.");
  const ref = fs().collection("archived_files").doc();
  await ref.set({ id: ref.id, org_id: org, kind: "file", name: String(name).slice(0, 200), mime: String(mime || "application/octet-stream").slice(0, 100), size, chunks, created_at: now() });
  return ref.id;
}
export async function fileChunk(org: string, id: string, i: number, b64: string) {
  const ref = fs().collection("archived_files").doc(id);
  const s = await ref.get();
  if (!s.exists || s.data()!.org_id !== org || s.data()!.kind !== "file") throw new HttpError(404, "Niet gevonden");
  if (!Number.isInteger(i) || i < 0 || i >= s.data()!.chunks) throw new HttpError(400, "Ongeldig deel.");
  if (typeof b64 !== "string" || !b64 || b64.length > CHUNK_MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw new HttpError(400, "Ongeldig deel.");
  await ref.collection("chunks").doc(String(i)).set({ org_id: org, i, data: b64 });
  return true;
}
export async function fileGetChunk(id: string, i: number) {
  const c = await fs().collection("archived_files").doc(id).collection("chunks").doc(String(i)).get();
  if (!c.exists) throw new HttpError(404, "Deel niet gevonden");
  return c.data()!.data as string;
}
export async function fileDelete(org: string, id: string) {
  const ref = fs().collection("archived_files").doc(id);
  const s = await ref.get();
  if (!s.exists) return false;
  if (s.data()!.org_id !== org || s.data()!.kind !== "file") throw new HttpError(403, "Archiefkopieën van facturen kunnen niet verwijderd worden.");
  const cs = await ref.collection("chunks").get();
  const b = fs().batch(); cs.docs.forEach((d) => b.delete(d.ref)); b.delete(ref); await b.commit();
  return true;
}
