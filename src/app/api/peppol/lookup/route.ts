import { supabaseServer } from "@/lib/supabase/server";

/** Controle of een ontvanger op het Peppol-netwerk staat, via de openbare Peppol Directory (directory.peppol.eu). */
export async function GET(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ found: false, error: "Niet aangemeld" }, { status: 401 });
  const id = (new URL(req.url).searchParams.get("id") ?? "").trim();
  if (!/^\d{4}:[\w.\-]+$/.test(id)) return Response.json({ found: false, error: "Peppol-ID moet de vorm schema:waarde hebben, bv. 0208:0123456789" });
  try {
    const res = await fetch(`https://directory.peppol.eu/search/1.0/json?participant=${encodeURIComponent("iso6523-actorid-upis::" + id)}`, { signal: AbortSignal.timeout(12000), cache: "no-store" });
    if (!res.ok) return Response.json({ found: false, error: `Peppol Directory HTTP ${res.status}` });
    const j = await res.json();
    const m = j.matches?.[0];
    return Response.json({ found: (j["total-result-count"] ?? 0) > 0, name: m?.entities?.[0]?.name?.[0]?.name ?? null, docTypes: (m?.docTypes ?? []).length });
  } catch (e) {
    return Response.json({ found: false, error: (e as Error).message });
  }
}
