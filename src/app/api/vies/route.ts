import { normalizeVatNumber } from "@/lib/core/vat";
import { supabaseServer } from "@/lib/supabase/server";

/** Btw-nummercontrole via de officiële VIES REST-API van de Europese Commissie. */
export async function GET(req: Request) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ status: "unavailable", error: "Niet aangemeld" }, { status: 401 });
  const n = normalizeVatNumber(new URL(req.url).searchParams.get("vat"));
  if (!n) return Response.json({ status: "invalid", error: "Ongeldig formaat" });
  try {
    const res = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${n.country}/vat/${encodeURIComponent(n.number)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000), cache: "no-store" });
    if (!res.ok) return Response.json({ status: "unavailable", error: `VIES HTTP ${res.status}` });
    const j = await res.json();
    if (j.userError && j.userError !== "VALID" && j.userError !== "INVALID") return Response.json({ status: "unavailable", error: j.userError });
    return Response.json({ status: j.isValid ? "valid" : "invalid", name: j.name && j.name !== "---" ? j.name : undefined, address: j.address && j.address !== "---" ? j.address : undefined, requestDate: j.requestDate });
  } catch (e) {
    return Response.json({ status: "unavailable", error: (e as Error).message });
  }
}
