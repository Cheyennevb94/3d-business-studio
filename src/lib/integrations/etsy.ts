/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { encrypt, decrypt } from "@/lib/integrations/crypto";

/**
 * Etsy Open API v3 (officieel). OAuth 2.0 met PKCE.
 * Documentatie: https://developer.etsy.com/documentation/essentials/authentication
 * Header x-api-key = "<keystring>:<shared secret>".
 */
export const ETSY_SCOPES = ["transactions_r", "transactions_w", "listings_r", "listings_w", "shops_r", "profile_r", "email_r"];
const API = "https://api.etsy.com/v3";

export function etsyConfigured() { return !!(process.env.ETSY_KEYSTRING && process.env.ETSY_SHARED_SECRET); }
export function apiKeyHeader() {
  if (!etsyConfigured()) throw new Error("Etsy is nog niet geconfigureerd: ETSY_KEYSTRING en ETSY_SHARED_SECRET ontbreken op de server.");
  return `${process.env.ETSY_KEYSTRING}:${process.env.ETSY_SHARED_SECRET}`;
}
export function pkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge, state: randomBytes(16).toString("base64url") };
}

type Tokens = { access_token: string; refresh_token: string; expires_at: number };
async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${API}/public/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  const j = await res.json();
  if (!res.ok) throw new Error(`Etsy-token: ${j.error_description ?? j.error ?? res.status}`);
  return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (Number(j.expires_in ?? 3600) - 60) * 1000 };
}
export function exchangeCode(code: string, verifier: string, redirectUri: string) {
  return tokenRequest({ grant_type: "authorization_code", client_id: process.env.ETSY_KEYSTRING!, redirect_uri: redirectUri, code, code_verifier: verifier });
}

/** Client voor één organisatie; vernieuwt het access token automatisch en bewaart het versleuteld. */
export async function etsyClient(sb: SupabaseClient, orgId: string) {
  const { data: integ } = await sb.from("integrations").select("*").eq("org_id", orgId).eq("provider", "etsy").maybeSingle();
  if (!integ?.secret_enc || integ.status !== "connected") throw new Error("Etsy is niet gekoppeld.");
  let tokens: Tokens = JSON.parse(decrypt(integ.secret_enc));
  const ensure = async () => {
    if (Date.now() < tokens.expires_at) return;
    tokens = await tokenRequest({ grant_type: "refresh_token", client_id: process.env.ETSY_KEYSTRING!, refresh_token: tokens.refresh_token });
    await sb.from("integrations").update({ secret_enc: encrypt(JSON.stringify(tokens)) }).eq("id", integ.id);
  };
  const call = async (path: string, init: RequestInit = {}): Promise<any> => {
    await ensure();
    const res = await fetch(`${API}/application${path}`, { ...init, headers: { "x-api-key": apiKeyHeader(), authorization: `Bearer ${tokens.access_token}`, ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) } });
    if (res.status === 429) throw new Error("Etsy-limiet bereikt. Probeer het over een minuut opnieuw.");
    const text = await res.text();
    const j = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(`Etsy ${res.status}: ${j.error ?? text.slice(0, 200)}`);
    return j;
  };
  return { integ, call };
}

export const money = (m: any): number => (m && m.divisor ? Number(m.amount) / Number(m.divisor) : 0);

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

/** Zet een Etsy-receipt om naar bestelling + klant (+ optioneel conceptfactuur). Idempotent via etsy_receipts/orders unieke sleutels. */
export async function importReceipt(sb: SupabaseClient, orgId: string, r: any, opts: { createInvoiceDraft: boolean; via: "api" | "csv" }) {
  const receiptId = String(r.receipt_id);
  const { data: existingOrder } = await sb.from("orders").select("id,status,invoice_id").eq("org_id", orgId).eq("etsy_receipt_id", receiptId).maybeSingle();
  const country = (r.country_iso ?? "BE").toUpperCase();
  const shipped = !!r.is_shipped || (r.shipments ?? []).length > 0;
  const tracking = (r.shipments ?? [])[0];
  if (existingOrder) {
    const patch: Record<string, unknown> = {};
    if (shipped && !["shipped", "delivered", "cancelled"].includes(existingOrder.status)) { patch.status = "shipped"; patch.shipped_at = new Date().toISOString(); }
    if (tracking?.tracking_code) { patch.tracking_number = tracking.tracking_code; patch.carrier = tracking.carrier_name; }
    if (String(r.status).toLowerCase() === "canceled" || String(r.status).toLowerCase() === "fully refunded") { patch.status = "cancelled"; patch.payment_status = "refunded"; }
    if (Object.keys(patch).length) await sb.from("orders").update(patch).eq("id", existingOrder.id);
    await sb.from("etsy_receipts").upsert({ org_id: orgId, receipt_id: receiptId, payload: r, order_id: existingOrder.id, imported_via: opts.via }, { onConflict: "org_id,receipt_id" });
    return { created: false, orderId: existingOrder.id };
  }
  // klant (dedupe op Etsy-koper-ID)
  const buyerId = r.buyer_user_id ? String(r.buyer_user_id) : null;
  let customerId: string | null = null;
  if (buyerId) {
    const { data: c } = await sb.from("customers").select("id").eq("org_id", orgId).eq("etsy_buyer_id", buyerId).maybeSingle();
    customerId = c?.id ?? null;
  }
  if (!customerId) {
    const [first, ...rest] = String(r.name ?? "Etsy-klant").split(" ");
    const { data: num } = await sb.rpc("next_number", { p_org: orgId, p_series: "K" });
    const { data: c, error } = await sb.from("customers").insert({
      org_id: orgId, customer_number: num, type: "private", first_name: first, last_name: rest.join(" ") || null, email: r.buyer_email ?? null,
      billing_street: [r.first_line, r.second_line].filter(Boolean).join(", ") || null, billing_postal_code: r.zip ?? null, billing_city: r.city ?? null, billing_country: country,
      source: "etsy", etsy_buyer_id: buyerId,
    }).select("id").single();
    if (error) throw new Error(error.message);
    customerId = c.id;
  }
  const { data: onum } = await sb.rpc("next_number", { p_org: orgId, p_series: "O" });
  const tx: any[] = r.transactions ?? [];
  const status = String(r.status ?? "").toLowerCase();
  const { data: order, error: oerr } = await sb.from("orders").insert({
    org_id: orgId, number: onum, title: tx.map((t) => t.title).join(", ").slice(0, 120) || `Etsy ${receiptId}`, customer_id: customerId, source: "etsy",
    status: status === "canceled" ? "cancelled" : shipped ? "shipped" : r.is_paid ? "ready_to_print" : "awaiting_payment",
    payment_status: status.includes("refund") ? "refunded" : r.is_paid ? "paid" : "unpaid",
    total_incl: money(r.grandtotal).toFixed(2), etsy_receipt_id: receiptId,
    personalization: tx.map((t) => (t.variations ?? []).map((v: any) => `${v.formatted_name}: ${v.formatted_value}`).join("; ")).filter(Boolean).join("\n") || null,
    notes: [r.message_from_buyer ? `Bericht koper: ${r.message_from_buyer}` : null, r.gift_message ? `Cadeaubericht: ${r.gift_message}` : null].filter(Boolean).join("\n") || null,
    carrier: tracking?.carrier_name ?? null, tracking_number: tracking?.tracking_code ?? null,
    due_date: r.expected_ship_date ? new Date(r.expected_ship_date * 1000).toISOString().slice(0, 10) : null,
  }).select("id").single();
  if (oerr) throw new Error(oerr.message);
  // producten koppelen via listing_id
  const listingIds = tx.map((t) => String(t.listing_id)).filter(Boolean);
  const { data: prods } = listingIds.length ? await sb.from("products").select("id,etsy_listing_id,vat_rate").eq("org_id", orgId).in("etsy_listing_id", listingIds) : { data: [] as any[] };
  const pmap = new Map((prods ?? []).map((p: any) => [p.etsy_listing_id, p]));
  if (tx.length) await sb.from("order_items").insert(tx.map((t) => ({
    org_id: orgId, order_id: order.id, product_id: pmap.get(String(t.listing_id))?.id ?? null, name: t.title ?? "Etsy-artikel", quantity: t.quantity ?? 1, unit_price: money(t.price).toFixed(4),
    personalization: (t.variations ?? []).map((v: any) => `${v.formatted_name}: ${v.formatted_value}`).join("; ") || null,
  })));
  let invoiceId: string | null = null;
  if (opts.createInvoiceDraft && status !== "canceled") {
    const marketplaceVat = money(r.total_vat_cost) + money(r.total_tax_cost);
    const { data: inv } = await sb.from("invoices").insert({
      org_id: orgId, doc_type: "invoice", status: "draft", customer_id: customerId, source: "etsy", etsy_receipt_id: receiptId, order_id: order.id,
      price_mode: "incl", vat_confirmed: false, shipping: money(r.total_shipping_cost).toFixed(2), marketplace_vat: marketplaceVat.toFixed(2),
      doc_discount_type: money(r.discount_amt) > 0 ? "amount" : null, doc_discount_value: money(r.discount_amt) > 0 ? money(r.discount_amt).toFixed(4) : null,
      notes: `Etsy-bestelling ${receiptId}${!EU.includes(country) ? ". Bestemming buiten de EU: controleer btw/uitvoer." : ""}${marketplaceVat > 0 ? ` Door Etsy geïnde belasting: ${marketplaceVat.toFixed(2)} (apart gehouden).` : ""}`,
    }).select("id").single();
    if (inv) {
      invoiceId = inv.id;
      await sb.from("invoice_lines").insert(tx.map((t, i) => ({
        org_id: orgId, invoice_id: inv.id, position: i, product_id: pmap.get(String(t.listing_id))?.id ?? null, name: t.title ?? "Etsy-artikel", quantity: t.quantity ?? 1,
        unit_price: money(t.price).toFixed(4), vat_rate: pmap.get(String(t.listing_id))?.vat_rate ?? 21,
      })));
      await sb.from("orders").update({ invoice_id: inv.id }).eq("id", order.id);
    }
  }
  await sb.from("etsy_receipts").upsert({ org_id: orgId, receipt_id: receiptId, payload: r, order_id: order.id, invoice_id: invoiceId, imported_via: opts.via }, { onConflict: "org_id,receipt_id" });
  return { created: true, orderId: order.id };
}

const FEE_RE = /fee|listing|transaction|processing|offsite|ads|shipping_label|postage|vat|tax|subscription|share_save|renew/i;
const NOT_FEE_RE = /payment|deposit|disbursement|refund_to_buyer|reserve|sale/i;
export function ledgerToFee(e: any) {
  const amount = Number(e.amount) / 100;
  const type = String(e.ledger_type ?? "");
  if (amount >= 0 || !FEE_RE.test(type) || NOT_FEE_RE.test(type)) return null;
  return {
    date: new Date(Number(e.create_date ?? e.created_timestamp) * 1000).toISOString().slice(0, 10), fee_type: type, description: e.description ?? type,
    amount: Math.abs(amount).toFixed(2), external_id: String(e.entry_id), receipt_id: /receipt/i.test(String(e.reference_type ?? "")) ? String(e.reference_id) : null,
  };
}
