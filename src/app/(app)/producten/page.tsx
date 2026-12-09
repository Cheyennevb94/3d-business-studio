"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Package, Plus } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useList, insertRow, useSignedUrl } from "@/lib/data";
import { Badge, Button, Empty, PageHeader } from "@/components/ui";
import { ListToolbar } from "@/components/list-tools";
import { formatEUR, D } from "@/lib/core/money";

function Thumb({ path }: { path?: string }) {
  const url = useSignedUrl(path);
  return url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <Package className="size-8 text-muted" />;
}

export default function Products() {
  const org = useOrg();
  const router = useRouter();
  const { rows, loading } = useList("products", { order: [["name", true]] });
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const cats = [...new Set(rows.map((r) => r.category).filter(Boolean))] as string[];
  const list = rows.filter((r) => (cat === "all" || r.category === cat) && (!q || [r.name, r.sku, r.article_number, r.category, r.material].join(" ").toLowerCase().includes(q.toLowerCase())));
  async function create() { const p = await insertRow("products", org.id, { name: "Nieuw product", vat_rate: org.default_vat_rate }); if (p) router.push(`/producten/${p.id}`); }
  return (
    <>
      <PageHeader title="Productcatalogus" subtitle="Alle 3D-geprinte producten met kostprijs, verkoopprijs, voorraad en bestanden." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={create}>Nieuw product</Button>} />
      <ListToolbar q={q} setQ={setQ} filters={[{ value: cat, onChange: setCat, options: [{ value: "all", label: "Alle categorieën" }, ...cats.map((c) => ({ value: c, label: c }))] }]} />
      {!loading && !rows.length ? <Empty icon={<Package className="size-8" />} title="Nog geen producten" text="Maak een product aan of bereken een prijs in de calculator en sla die op als product." action={<Button variant="primary" onClick={create}>Nieuw product</Button>} /> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((p) => {
            const margin = D(p.sale_price).gt(0) ? D(p.sale_price).minus(D(p.cost_price)).div(D(p.sale_price)).mul(100) : null;
            return (
              <Link key={p.id} href={`/producten/${p.id}`} className="overflow-hidden rounded-xl border border-line bg-panel transition hover:border-brand/50 hover:shadow-md">
                <div className="grid aspect-[4/3] place-items-center bg-panel2"><Thumb path={p.images?.[0]} /></div>
                <div className="space-y-1 p-3">
                  <div className="flex items-start justify-between gap-2"><div className="font-medium leading-tight">{p.name}</div>{!p.active && <Badge>Inactief</Badge>}</div>
                  <div className="text-xs text-muted">{[p.sku, p.material, p.category].filter(Boolean).join(" · ")}</div>
                  <div className="flex items-end justify-between pt-1">
                    <div><div className="num font-semibold">{formatEUR(D(p.sale_price).mul(D(1).plus(D(p.vat_rate).div(100))))}</div><div className="text-[11px] text-muted">incl. btw · kost {formatEUR(p.cost_price)}</div></div>
                    <div className="text-right text-xs">{margin && <Badge tone={margin.lt(20) ? "amber" : "green"}>{margin.toFixed(0)}% marge</Badge>}<div className="mt-1 text-muted">Voorraad {Number(p.stock ?? 0)}</div></div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
