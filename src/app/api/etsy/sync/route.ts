/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { etsyClient, importReceipt, ledgerToFee, money } from "@/lib/integrations/etsy";

export const maxDuration = 60;

/** Synchroniseert bestellingen (receipts), kosten (ledger) en listings. Herhaalbaar zonder dubbels. */
export async function POST(req: Request) {
  try {
    const { orgId, what = "all" } = await req.json();
    const { sb } = await requireOrgAccess(orgId);
    const { data: org } = await sb.from("organizations").select("etsy_settings").eq("id", orgId).single();
    const { integ, call } = await etsyClient(sb, orgId);
    const shopId = integ.config?.shop_id;
    if (!shopId) throw new HttpError(400, "Geen Etsy-shop gevonden voor dit account.");
    const since = integ.last_sync_at ? Math.floor(new Date(integ.last_sync_at).getTime() / 1000) - 3 * 86400 : Math.floor(Date.now() / 1000) - 90 * 86400;
    const out = { orders: 0, updated: 0, fees: 0, listings: 0, errors: [] as string[] };
    try {
      if (what === "all" || what === "orders") {
        for (let offset = 0; offset < 2000; offset += 100) {
          const page = await call(`/shops/${shopId}/receipts?min_last_modified=${since}&limit=100&offset=${offset}`);
          for (const r of page.results ?? []) {
            try { const res = await importReceipt(sb, orgId, r, { createInvoiceDraft: org?.etsy_settings?.auto_invoice_drafts !== false, via: "api" }); res.created ? out.orders++ : out.updated++; }
            catch (e) { out.errors.push(`Receipt ${r.receipt_id}: ${(e as Error).message}`); }
          }
          if ((page.results ?? []).length < 100) break;
        }
      }
      if (what === "all" || what === "fees") {
        const max = Math.floor(Date.now() / 1000);
        for (let offset = 0; offset < 5000; offset += 100) {
          const page = await call(`/shops/${shopId}/payment-account/ledger-entries?min_created=${since}&max_created=${max}&limit=100&offset=${offset}`);
          const fees = (page.results ?? []).map(ledgerToFee).filter(Boolean).map((f: any) => ({ ...f, org_id: orgId }));
          if (fees.length) {
            const { error } = await sb.from("etsy_fees").upsert(fees, { onConflict: "org_id,external_id", ignoreDuplicates: true });
            if (error) out.errors.push(error.message); else out.fees += fees.length;
          }
          if ((page.results ?? []).length < 100) break;
        }
        // kosten per bestelling optellen
        const { data: perReceipt } = await sb.from("etsy_fees").select("receipt_id,amount").eq("org_id", orgId).not("receipt_id", "is", null);
        const sums = new Map<string, number>();
        (perReceipt ?? []).forEach((f: any) => sums.set(f.receipt_id, (sums.get(f.receipt_id) ?? 0) + Number(f.amount)));
        for (const [rid, s] of sums) await sb.from("orders").update({ etsy_fees: s.toFixed(2) }).eq("org_id", orgId).eq("etsy_receipt_id", rid);
      }
      if (what === "all" || what === "listings") {
        for (let offset = 0; offset < 1000; offset += 100) {
          const page = await call(`/shops/${shopId}/listings?state=active&limit=100&offset=${offset}`);
          for (const l of page.results ?? []) {
            const { data: p } = await sb.from("products").select("id").eq("org_id", orgId).eq("etsy_listing_id", String(l.listing_id)).maybeSingle();
            const etsy = { etsy_listing_id: String(l.listing_id), etsy_listing_url: l.url ?? null };
            if (p) await sb.from("products").update({ ...etsy, stock: l.quantity ?? undefined }).eq("id", p.id);
            else if (org?.etsy_settings?.import_listings !== false) {
              await sb.from("products").insert({ org_id: orgId, name: l.title, description: l.description?.slice(0, 4000) ?? null, sku: (l.skus ?? [])[0] ?? null, sale_price: (money(l.price) / 1.21).toFixed(4), vat_rate: 21, stock: l.quantity ?? 0, ...etsy });
              out.listings++;
            }
          }
          if ((page.results ?? []).length < 100) break;
        }
      }
      await sb.from("integrations").update({ last_sync_at: new Date().toISOString(), last_error: out.errors[0] ?? null }).eq("id", integ.id);
    } catch (e) {
      await sb.from("integrations").update({ last_error: (e as Error).message.slice(0, 500) }).eq("id", integ.id);
      throw e;
    }
    return Response.json(out);
  } catch (e) { return errorResponse(e); }
}
