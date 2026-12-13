/* eslint-disable @typescript-eslint/no-explicit-any */
import { adminDb, errorResponse, HttpError, requireOrgAccess, requireUser } from "@/lib/db/server";
import * as ops from "@/lib/db/ops";

async function orgOf(table: string, id: string) {
  if (typeof id !== "string" || !id) throw new HttpError(400, "ID ontbreekt");
  const s = await adminDb().collection(table).doc(id).get();
  if (!s.exists) throw new HttpError(404, "Niet gevonden");
  return s.data()!.org_id as string;
}

/** Serverfuncties die de app aanroept (vroeger databankfuncties). */
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) {
  try {
    const { name } = await ctx.params;
    const a: any = await req.json().catch(() => ({}));
    switch (name) {
      case "get_public_quote": return Response.json({ data: await ops.getPublicQuote(String(a.p_token ?? "")) });
      case "respond_public_quote": return Response.json({ data: await ops.respondPublicQuote(String(a.p_token ?? ""), !!a.p_accept, a.p_name, a.p_reason) });
      case "create_organization": { const u = await requireUser(req); return Response.json({ data: await ops.createOrganization(u.uid, String(a.p_name ?? "Mijn bedrijf"), !!a.p_demo) }); }
      case "next_number": { await requireOrgAccess(req, a.p_org); return Response.json({ data: await ops.nextNumber(a.p_org, String(a.p_series), a.p_year ? Number(a.p_year) : undefined) }); }
      case "finalize_invoice": { const org = await orgOf("invoices", a.p_id); const { user } = await requireOrgAccess(req, org); return Response.json({ data: await ops.finalizeInvoice(org, a.p_id, user.uid) }); }
      case "anonymize_customer": { const org = await orgOf("customers", a.p_id); await requireOrgAccess(req, org, true); await ops.anonymizeCustomer(org, a.p_id); return Response.json({ data: null }); }
      case "generate_recurring_invoices": { const { user } = await requireOrgAccess(req, a.p_org); return Response.json({ data: await ops.generateRecurring(a.p_org, user.uid) }); }
      case "record_payment": {
        const { user } = await requireOrgAccess(req, a.p_org);
        const p = a.payment ?? {};
        const allowed = ["invoice_id", "order_id", "date", "amount", "method", "reference", "is_deposit", "notes"];
        const clean = Object.fromEntries(Object.entries(p).filter(([k]) => allowed.includes(k)));
        if (!Number.isFinite(Number(clean.amount)) || Number(clean.amount) === 0) throw new HttpError(400, "Ongeldig bedrag");
        return Response.json({ data: await ops.changePayment(a.p_org, user.uid, { add: { ...clean, confirmed_by: "manual" } }) });
      }
      case "delete_payment": { const org = await orgOf("payments", a.p_id); const { user } = await requireOrgAccess(req, org); return Response.json({ data: await ops.changePayment(org, user.uid, { removeId: a.p_id }) }); }
      case "set_print_job_status": { const org = await orgOf("print_jobs", a.p_id); await requireOrgAccess(req, org); return Response.json({ data: await ops.setPrintJobStatus(org, a.p_id, String(a.p_status)) }); }
      case "archive_file": { const org = await orgOf("invoices", a.p_invoice); await requireOrgAccess(req, org); return Response.json({ data: await ops.archiveFile(org, a.p_invoice, a.p_kind, String(a.p_data ?? "")) }); }
      case "get_archived_file": {
        if (typeof a.p_id !== "string" || !a.p_id) throw new HttpError(400, "ID ontbreekt");
        const f = await ops.getArchivedFile(a.p_id); await requireOrgAccess(req, f.org_id);
        return Response.json({ data: { mime: f.mime, data: f.data, chunks: f.chunks, name: f.name, sha256: f.sha256 } });
      }
      case "file_get_chunk": {
        if (typeof a.p_id !== "string" || !a.p_id) throw new HttpError(400, "ID ontbreekt");
        const f = await ops.getArchivedFile(a.p_id); await requireOrgAccess(req, f.org_id);
        return Response.json({ data: await ops.fileGetChunk(a.p_id, Number(a.p_i)) });
      }
      case "file_start": { await requireOrgAccess(req, a.p_org); return Response.json({ data: await ops.fileStart(a.p_org, String(a.p_name ?? "bestand"), String(a.p_mime ?? ""), Number(a.p_size), Number(a.p_chunks)) }); }
      case "file_chunk": { await requireOrgAccess(req, a.p_org); return Response.json({ data: await ops.fileChunk(a.p_org, String(a.p_id), Number(a.p_i), String(a.p_data ?? "")) }); }
      case "file_delete": { await requireOrgAccess(req, a.p_org); return Response.json({ data: await ops.fileDelete(a.p_org, String(a.p_id)) }); }
      default: throw new HttpError(404, "Onbekende functie");
    }
  } catch (e) { return errorResponse(e); }
}
