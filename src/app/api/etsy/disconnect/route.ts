import { requireOrgAccess, errorResponse } from "@/lib/db/server";

export async function POST(req: Request) {
  try {
    const { orgId } = await req.json();
    const { sb } = await requireOrgAccess(req, orgId, true);
    await sb.from("integrations").update({ status: "disconnected", secret_enc: null }).eq("org_id", orgId).eq("provider", "etsy");
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
