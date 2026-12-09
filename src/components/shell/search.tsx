"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/lib/app-context";
import { customerName } from "@/lib/types";

type Hit = { href: string; label: string; kind: string };
export function GlobalSearch({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const { org } = useApp();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [setOpen]);
  useEffect(() => {
    if (!org || q.trim().length < 2) { setHits([]); return; }
    const sb = supabaseBrowser();
    const term = `%${q.trim().replace(/[%_,()]/g, " ")}%`;
    const tm = setTimeout(async () => {
      const [c, i, qu, p, o] = await Promise.all([
        sb.from("customers").select("id,type,first_name,last_name,company_name,email").eq("org_id", org.id).or(`first_name.ilike.${term},last_name.ilike.${term},company_name.ilike.${term},email.ilike.${term},customer_number.ilike.${term}`).limit(6),
        sb.from("invoices").select("id,number,customer_snapshot,doc_type").eq("org_id", org.id).or(`number.ilike.${term}`).limit(6),
        sb.from("quotes").select("id,number,customer_snapshot").eq("org_id", org.id).or(`number.ilike.${term}`).limit(6),
        sb.from("products").select("id,name,sku").eq("org_id", org.id).or(`name.ilike.${term},sku.ilike.${term}`).limit(6),
        sb.from("orders").select("id,number,title").eq("org_id", org.id).or(`number.ilike.${term},title.ilike.${term},tracking_number.ilike.${term}`).limit(6),
      ]);
      setHits([
        ...(c.data ?? []).map((r) => ({ href: `/klanten/${r.id}`, label: customerName(r as never), kind: "Klant" })),
        ...(i.data ?? []).map((r) => ({ href: `/facturen/${r.id}`, label: `${r.number} – ${r.customer_snapshot?.name ?? ""}`, kind: "Factuur" })),
        ...(qu.data ?? []).map((r) => ({ href: `/offertes/${r.id}`, label: `${r.number} – ${r.customer_snapshot?.name ?? ""}`, kind: "Offerte" })),
        ...(p.data ?? []).map((r) => ({ href: `/producten/${r.id}`, label: `${r.name}${r.sku ? ` (${r.sku})` : ""}`, kind: "Product" })),
        ...(o.data ?? []).map((r) => ({ href: `/bestellingen/${r.id}`, label: `${r.number ?? ""} ${r.title ?? ""}`, kind: "Bestelling" })),
      ]);
    }, 200);
    return () => clearTimeout(tm);
  }, [q, org]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[55] flex items-start justify-center bg-black/50 p-4 pt-[10vh]" onClick={() => setOpen(false)}>
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-5 text-muted" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); if (e.key === "Enter" && hits[0]) { router.push(hits[0].href); setOpen(false); } }}
            placeholder="Zoek klanten, facturen, offertes, producten, bestellingen…" className="h-14 flex-1 bg-transparent outline-none" />
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2">
          {hits.map((h) => (
            <button key={h.href} onClick={() => { router.push(h.href); setOpen(false); }} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-panel2">
              <span className="truncate">{h.label}</span><span className="text-xs text-muted">{h.kind}</span>
            </button>
          ))}
          {q.length >= 2 && !hits.length && <div className="p-4 text-center text-sm text-muted">Geen resultaten</div>}
        </div>
      </div>
    </div>
  );
}
