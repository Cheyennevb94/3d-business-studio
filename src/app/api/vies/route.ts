import { normalizeVatNumber } from "@/lib/core/vat";
import { requireUser } from "@/lib/db/server";

/** Btw-nummercontrole via de officiële VIES REST-API van de Europese Commissie. */
export async function GET(req: Request) {
  try { await requireUser(req); } catch { return Response.json({ status: "unavailable", error: "Niet aangemeld" }, { status: 401 }); }
  const n = normalizeVatNumber(new URL(req.url).searchParams.get("vat"));
  if (!n) return Response.json({ status: "invalid", error: "Ongeldig formaat" });
  const busy = ["MS_MAX_CONCURRENT_REQ", "GLOBAL_MAX_CONCURRENT_REQ", "MS_UNAVAILABLE", "SERVICE_UNAVAILABLE", "TIMEOUT"];
  const MSG: Record<string, string> = {
    MS_MAX_CONCURRENT_REQ: "De btw-dienst van dit land is even overbelast. Probeer over een minuutje opnieuw.",
    GLOBAL_MAX_CONCURRENT_REQ: "VIES is even overbelast. Probeer over een minuutje opnieuw.",
    MS_UNAVAILABLE: "De btw-dienst van dit land is tijdelijk niet beschikbaar.",
    SERVICE_UNAVAILABLE: "VIES is tijdelijk niet beschikbaar.",
    TIMEOUT: "VIES antwoordde niet op tijd.",
  };
  for (let attempt = 0; attempt < 3; attempt++) try {
    if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
    const res = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${n.country}/vat/${encodeURIComponent(n.number)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000), cache: "no-store" });
    if (!res.ok) return Response.json({ status: "unavailable", error: `VIES HTTP ${res.status}` });
    const j = await res.json();
    if (j.userError && j.userError !== "VALID" && j.userError !== "INVALID") {
      if (busy.includes(j.userError) && attempt < 2) continue;
      return Response.json({ status: "unavailable", error: MSG[j.userError] ?? `VIES: ${j.userError}` });
    }
    return Response.json({ status: j.isValid ? "valid" : "invalid", name: j.name && j.name !== "---" ? j.name : undefined, address: j.address && j.address !== "---" ? j.address : undefined, requestDate: j.requestDate });
  } catch (e) {
    if (attempt < 2) continue;
    return Response.json({ status: "unavailable", error: `VIES niet bereikbaar: ${(e as Error).message}` });
  }
  return Response.json({ status: "unavailable", error: "VIES niet bereikbaar." });
}
