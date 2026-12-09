import { requireOrgAccess, errorResponse, HttpError } from "@/lib/supabase/server";
import { importReceipt } from "@/lib/integrations/etsy";

/** Import van Etsy-bestellingen uit een CSV-export (werkt zonder Etsy-API). Ontdubbelt op Order ID. */
export async function POST(req: Request) {
  try {
    const { orgId, receipts, createInvoiceDraft } = await req.json();
    const { sb } = await requireOrgAccess(orgId);
    if (!Array.isArray(receipts) || receipts.length > 1000) throw new HttpError(400, "Ongeldige of te grote import (max. 1000 bestellingen).");
    const out = { created: 0, existing: 0, errors: [] as string[] };
    for (const r of receipts) {
      try { const res = await importReceipt(sb, orgId, r, { createInvoiceDraft: !!createInvoiceDraft, via: "csv" }); res.created ? out.created++ : out.existing++; }
      catch (e) { out.errors.push(`${r.receipt_id}: ${(e as Error).message}`); }
    }
    return Response.json(out);
  } catch (e) { return errorResponse(e); }
}
