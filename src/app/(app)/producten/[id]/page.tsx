"use client";
import { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calculator, Trash2, Upload, X, FileBox, Loader2 } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useAutosave, useRecord, uploadFile, uploadImage, deleteStoredFile, deleteRow, useSignedUrl, signedUrl } from "@/lib/data";
import { toast } from "@/components/ui";
import { MATERIALS, type Row } from "@/lib/types";
import { Button, Card, Checkbox, Field, Input, PageHeader, SaveIndicator, Select, Textarea } from "@/components/ui";
import { formatEUR, D } from "@/lib/core/money";

function Img({ path, onRemove }: { path: string; onRemove: () => void }) {
  const url = useSignedUrl(path);
  return <div className="relative size-28 overflow-hidden rounded-lg border border-line bg-panel2">{url && <img src={url} alt="" className="h-full w-full object-cover" />}<button onClick={onRemove} className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white"><X className="size-3" /></button></div>;
}

export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const org = useOrg();
  const router = useRouter();
  const { row: p, setRow, loading } = useRecord("products", id);
  const { update, state } = useAutosave("products", p, setRow as (r: Row) => void);
  if (loading || !p) return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
  const incl = D(p.sale_price).mul(D(1).plus(D(p.vat_rate).div(100)));
  const profit = D(p.sale_price).minus(D(p.cost_price));
  const T = (k: string, label: string, type = "text", cls = "") => <Field label={label} className={cls}><Input type={type} step="any" value={p[k] ?? ""} onChange={(e) => update({ [k]: e.target.value === "" ? null : e.target.value })} /></Field>;
  return (
    <>
      <div className="mb-2"><Link href="/producten" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Producten</Link></div>
      <PageHeader title={p.name || "Product"} subtitle={<SaveIndicator state={state} />} actions={<>
        <Link href={p.calculation_id ? `/calculator?id=${p.calculation_id}` : "/calculator"}><Button icon={<Calculator className="size-4" />}>{p.calculation_id ? "Berekening openen" : "Prijs berekenen"}</Button></Link>
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={async () => { if (confirm("Product verwijderen?") && (await deleteRow("products", p.id))) router.push("/producten"); }}>Verwijderen</Button>
      </>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Card title="Algemeen">
            <div className="grid gap-4 sm:grid-cols-3">
              {T("name", "Productnaam", "text", "sm:col-span-3")}
              {T("article_number", "Artikelnummer")}{T("sku", "SKU")}{T("category", "Categorie")}
              <Field label="Beschrijving" className="sm:col-span-3"><Textarea value={p.description ?? ""} onChange={(e) => update({ description: e.target.value })} /></Field>
              <Field label="Materiaal"><Select value={p.material ?? ""} onChange={(e) => update({ material: e.target.value })}><option value="">—</option>{MATERIALS.map((m) => <option key={m}>{m}</option>)}{p.material && !MATERIALS.includes(p.material) && <option>{p.material}</option>}</Select></Field>
              <Field label="Beschikbare kleuren" className="sm:col-span-2" hint="Gescheiden door komma's"><Input value={(p.colors ?? []).join(", ")} onChange={(e) => update({ colors: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} /></Field>
              {T("length_mm", "Lengte (mm)", "number")}{T("width_mm", "Breedte (mm)", "number")}{T("height_mm", "Hoogte (mm)", "number")}
              {T("weight_g", "Gewicht (g)", "number")}{T("print_minutes", "Printtijd (min)", "number")}
            </div>
          </Card>
          <Card title="Foto's en bestanden">
            <div className="flex flex-wrap gap-3">
              {(p.images ?? []).map((path: string) => <Img key={path} path={path} onRemove={() => update({ images: p.images.filter((x: string) => x !== path) })} />)}
              <label className="grid size-28 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-line text-xs text-muted hover:border-brand">
                <span className="flex flex-col items-center gap-1"><Upload className="size-5" />Foto</span>
                <input type="file" accept="image/*" multiple className="hidden" onChange={async (e) => {
                  const paths: string[] = [];
                  const files = Array.from(e.target.files ?? []); e.target.value = "";
                  const inline = (p.images ?? []).filter((x: string) => x.startsWith("data:")).length;
                  for (const f of files) {
                    const x = await uploadImage(org.id, `products/${p.id}`, f);
                    if (!x) continue;
                    if (x.startsWith("data:") && inline + paths.filter((y) => y.startsWith("data:")).length >= 5) { toast.error("Maximaal 5 foto's per product."); break; }
                    paths.push(x);
                  }
                  if (paths.length) toast.ok(paths.length === 1 ? "Foto toegevoegd." : `${paths.length} foto's toegevoegd.`);
                  update({ images: [...(p.images ?? []), ...paths] });
                }} />
              </label>
            </div>
            <div className="mt-4 space-y-2">
              {(p.files ?? []).map((path: string) => (
                <div key={path} className="flex items-center gap-2 text-sm"><FileBox className="size-4 text-muted" /><button className="underline" onClick={async () => { const u = await signedUrl(path); if (u) window.open(u); }}>{path.split("/").pop()?.replace(/^\d+-/, "")}</button><button onClick={() => { update({ files: p.files.filter((x: string) => x !== path) }); void deleteStoredFile(org.id, path); }} className="text-muted hover:text-red-500"><X className="size-3" /></button></div>
              ))}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-panel2"><Upload className="size-4" />STL / 3MF toevoegen
                <input type="file" accept=".stl,.3mf,.gcode,.step,.obj" multiple className="hidden" onChange={async (e) => {
                  const paths: string[] = [];
                  for (const f of Array.from(e.target.files ?? [])) { if (f.size > 20_000_000) { toast.error(`${f.name} is te groot (max. 20 MB).`); continue; } const x = await uploadFile(org.id, `products/${p.id}/files`, f); if (x) paths.push(x); }
                  update({ files: [...(p.files ?? []), ...paths] });
                }} />
              </label>
            </div>
          </Card>
          <Card title="Licentie, personalisatie & Etsy">
            <div className="grid gap-4 sm:grid-cols-2">
              {T("license", "Licentie (bron/ontwerper)")}
              <Field label="Commerciële verkooprechten"><Select value={p.commercial_rights == null ? "" : String(p.commercial_rights)} onChange={(e) => update({ commercial_rights: e.target.value === "" ? null : e.target.value === "true" })}><option value="">Onbekend</option><option value="true">Ja, commercieel verkopen toegestaan</option><option value="false">Nee / niet toegestaan</option></Select></Field>
              <div className="sm:col-span-2"><Checkbox label="Gepersonaliseerd product" hint="Naamplaatjes, sleutelhangers, maatwerk…" checked={!!p.personalizable} onChange={(b) => update({ personalizable: b })} /></div>
              {p.personalizable && T("personalization_hint", "Wat moet de klant opgeven?", "text", "sm:col-span-2")}
              {T("etsy_listing_url", "Link naar Etsy-advertentie", "url", "sm:col-span-2")}
            </div>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Prijs & voorraad">
            <div className="grid gap-3">
              {T("cost_price", "Kostprijs (€)", "number")}
              {T("sale_price", "Verkoopprijs excl. btw (€)", "number")}
              <Field label="Btw-tarief"><Select value={String(Number(p.vat_rate))} onChange={(e) => update({ vat_rate: e.target.value })}>{["21", "12", "6", "0"].map((x) => <option key={x} value={x}>{x}%</option>)}</Select></Field>
              <div className="rounded-lg bg-panel2 p-3 text-sm"><div className="flex justify-between"><span>Incl. btw</span><span className="num font-semibold">{formatEUR(incl)}</span></div><div className="flex justify-between"><span>Winst per stuk</span><span className={`num ${profit.lt(0) ? "text-red-500" : "text-emerald-600"}`}>{formatEUR(profit)}</span></div></div>
              {T("stock", "Voorraad (afgewerkt)", "number")}{T("min_stock", "Minimumvoorraad", "number")}
              <Checkbox label="Actief (zichtbaar in kiezers)" checked={!!p.active} onChange={(b) => update({ active: b })} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
