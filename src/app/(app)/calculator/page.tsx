"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Upload, Plus, Trash2, Save, Package, FileText, Receipt, Info, Loader2 } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { useList, insertRow, nextNumber, updateRow } from "@/lib/data";
import { calculate, type CalcInput } from "@/lib/core/calculator";
import { parseSlicerFile, type SlicerInfo } from "@/lib/core/slicer";
import { formatEUR, formatNum, formatPct, D } from "@/lib/core/money";
import { Button, Card, Field, Input, Modal, Notice, PageHeader, Select, Tabs, cn, toast } from "@/components/ui";
import { MATERIALS } from "@/lib/types";
import { supabaseBrowser } from "@/lib/supabase/client";
import { dueDateFor } from "@/lib/documents";

type Fil = { spool_id?: string; label: string; material: string; pricePerKg: string; grams: string; supportGrams: string; color?: string };

function Inner() {
  const org = useOrg();
  const router = useRouter();
  const params = useSearchParams();
  const c = org.calc_defaults ?? {};
  const printers = useList("printers", { order: [["sort", true]] });
  const spools = useList("filament_spools", { filters: [["archived", "eq", false]], order: [["material", true]] });
  const saved = useList("calculations", { order: [["updated_at", false]], limit: 50 });
  const [name, setName] = useState("Nieuwe berekening");
  const [calcId, setCalcId] = useState<string | null>(params.get("id"));
  const [printerId, setPrinterId] = useState<string>("");
  const [fils, setFils] = useState<Fil[]>([{ label: "Filament 1", material: "PLA", pricePerKg: "20", grams: "", supportGrams: "" }]);
  const [v, setV] = useState<Record<string, string>>({
    printH: "", printM: "", purgeGrams: "", failureRatePct: String(c.failure_rate_pct ?? 5), kwhPrice: String(c.kwh_price ?? 0.3), printerPowerW: "", printerPurchasePrice: "",
    printerLifetimeHours: "5000", maintenancePerHour: "0", wearPerHour: "0", hourlyRate: String(c.hourly_rate ?? 30), designMin: "", prepMin: "5", postMin: "", assemblyMin: "",
    cleanMin: "", packMin: "", packaging: String(c.packaging ?? 0.5), shippingCost: "", licenseCost: "", hardwareCost: "", otherCost: "", piecesPerPrint: "1", partsPerProduct: "1",
    platformFeePct: "0", paymentFeePct: "0", paymentFeeFixed: "0", listingFee: "0", vatRate: String(org.vat_regime === "normal" ? org.default_vat_rate : 0),
    targetMode: "margin", targetValue: String(c.target_margin_pct ?? 40), roundTo: "none", channel: "direct",
  });
  const [info, setInfo] = useState<SlicerInfo | null>(null);
  const [parsing, setParsing] = useState(false);
  const [productOpen, setProductOpen] = useState(false);
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));

  // opgeslagen berekening laden
  useEffect(() => {
    const id = params.get("id");
    if (!id) return;
    supabaseBrowser().from("calculations").select("*").eq("id", id).single().then(({ data }) => {
      if (!data) return;
      setName(data.name); setCalcId(data.id);
      if (data.input?.v) setV((x) => ({ ...x, ...data.input.v }));
      if (data.input?.fils) setFils(data.input.fils);
      if (data.input?.printerId) setPrinterId(data.input.printerId);
    });
  }, [params]);

  // printer kiezen → machinegegevens invullen
  useEffect(() => {
    const p = printers.rows.find((r) => r.id === printerId);
    if (!p) return;
    setV((x) => ({ ...x, printerPowerW: String(p.power_w ?? ""), printerPurchasePrice: String(p.purchase_price ?? ""), printerLifetimeHours: String(p.lifetime_hours ?? 5000), maintenancePerHour: String(p.maintenance_per_hour ?? 0), wearPerHour: String(p.wear_per_hour ?? 0) }));
  }, [printerId, printers.rows]);

  // verkoopkanaal → kosten
  function setChannel(ch: string) {
    setV((x) => ({ ...x, channel: ch, ...(ch === "etsy" ? { platformFeePct: String(c.platform_fee_pct ?? 6.5), paymentFeePct: String(c.payment_fee_pct ?? 4), paymentFeeFixed: String(c.payment_fee_fixed ?? 0.3), listingFee: String(c.listing_fee ?? 0.19) } : { platformFeePct: "0", paymentFeePct: "0", paymentFeeFixed: "0", listingFee: "0" }) }));
  }

  const input: CalcInput = useMemo(() => ({
    filaments: fils.map((f) => ({ pricePerKg: f.pricePerKg, grams: f.grams, supportGrams: f.supportGrams })),
    purgeGrams: v.purgeGrams, failureRatePct: v.failureRatePct, printMinutes: D(v.printH).mul(60).plus(D(v.printM)).toString(),
    printerPowerW: v.printerPowerW, kwhPrice: v.kwhPrice, printerPurchasePrice: v.printerPurchasePrice, printerLifetimeHours: v.printerLifetimeHours,
    maintenancePerHour: v.maintenancePerHour, wearPerHour: v.wearPerHour,
    labor: { designMin: v.designMin, prepMin: v.prepMin, postMin: v.postMin, assemblyMin: v.assemblyMin, cleanMin: v.cleanMin, packMin: v.packMin },
    hourlyRate: v.hourlyRate, packaging: v.packaging, shippingCost: v.shippingCost, licenseCost: v.licenseCost, hardwareCost: v.hardwareCost, otherCost: v.otherCost,
    piecesPerPrint: v.piecesPerPrint, partsPerProduct: v.partsPerProduct, platformFeePct: v.platformFeePct, paymentFeePct: v.paymentFeePct, paymentFeeFixed: v.paymentFeeFixed,
    listingFee: v.listingFee, vatRate: v.vatRate, target: { mode: v.targetMode as "margin", value: v.targetValue }, roundTo: v.roundTo as CalcInput["roundTo"],
  }), [fils, v]);
  const r = useMemo(() => calculate(input), [input]);

  async function onFile(file: File) {
    setParsing(true);
    try {
      const i = await parseSlicerFile(file);
      setInfo(i);
      if (i.printSeconds) setV((x) => ({ ...x, printH: String(Math.floor(i.printSeconds! / 3600)), printM: String(Math.round((i.printSeconds! % 3600) / 60)) }));
      if (i.filaments.length) {
        setFils(i.filaments.map((f, k) => {
          const match = spools.rows.find((s) => s.material?.toUpperCase() === (f.type ?? "").toUpperCase() && (!f.color || s.color_hex?.toLowerCase() === f.color.toLowerCase().slice(0, 7)));
          return { spool_id: match?.id, label: match ? `${match.brand ?? ""} ${match.color_name ?? ""}`.trim() : `Filament ${k + 1}`, material: f.type ?? "PLA", color: f.color ?? undefined,
            pricePerKg: match ? D(match.purchase_price).div(D(match.weight_g || 1000)).mul(1000).toFixed(2) : fils[k]?.pricePerKg ?? "20", grams: f.grams != null ? String(f.grams) : "", supportGrams: "" };
        }));
      } else if (i.totalGrams != null) setFils((fs) => [{ ...fs[0], grams: String(i.totalGrams) }, ...fs.slice(1)]);
      if (i.objectCount && i.objectCount > 1) set("piecesPerPrint", String(i.objectCount));
      if (name === "Nieuwe berekening") setName(file.name.replace(/\.(gcode|3mf|stl|gco)(\.3mf)?$/i, ""));
      toast.ok("Bestand ingelezen.");
    } catch (e) { toast.error((e as Error).message); } finally { setParsing(false); }
  }

  async function save(): Promise<string | null> {
    const payload = { name, input: { v, fils, printerId, slicer: info }, result: { costPerProduct: r.costPerProduct.toFixed(4), priceExcl: r.priceExcl.toFixed(2), priceIncl: r.priceIncl.toFixed(2), profit: r.profit.toFixed(2), marginPct: r.marginPct.toFixed(2), markupPct: r.markupPct.toFixed(2), printMinutes: input.printMinutes, grams: r.materialGrams.toFixed(1) } };
    if (calcId) { await updateRow("calculations", calcId, payload); toast.ok("Berekening opgeslagen."); saved.reload(); return calcId; }
    const row = await insertRow("calculations", org.id, payload);
    if (row) { setCalcId(row.id); toast.ok("Berekening opgeslagen."); saved.reload(); return row.id; }
    return null;
  }
  const lineFromCalc = () => ({ name, description: fils.map((f) => `${f.material}${f.label && !f.label.startsWith("Filament") ? ` ${f.label}` : ""}`).join(", "), quantity: 1, unit_price: r.priceExcl.toFixed(2), vat_rate: v.vatRate });

  const N = (k: string, label: string, opts: { hint?: string; step?: string; suffix?: string } = {}) => (
    <Field label={label} hint={opts.hint}><div className="relative"><Input type="number" step={opts.step ?? "any"} min="0" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={opts.suffix ? "pr-10" : ""} />{opts.suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{opts.suffix}</span>}</div></Field>
  );

  return (
    <>
      <PageHeader title="3D-prijscalculator" subtitle="Kostprijs, verkoopprijs en winst per print – inclusief materiaal, machine, arbeid en verkoopkosten." actions={<>
        <Select className="w-56" value={calcId ?? ""} onChange={(e) => e.target.value ? router.push(`/calculator?id=${e.target.value}`) : router.push("/calculator")}>
          <option value="">Opgeslagen berekeningen…</option>{saved.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Button icon={<Save className="size-4" />} onClick={save}>Opslaan</Button>
      </>} />
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="Bestand importeren (optioneel)">
            <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line p-6 text-center text-sm hover:border-brand", parsing && "opacity-60")}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
              {parsing ? <Loader2 className="size-6 animate-spin" /> : <Upload className="size-6 text-brand" />}
              <span><strong>Sleep een bestand hierheen</strong> of klik om te kiezen</span>
              <span className="text-xs text-muted">G-code, .gcode.3mf of 3MF uit Bambu Studio, OrcaSlicer, Snapmaker Orca · STL voor afmetingen</span>
              <input type="file" accept=".gcode,.gco,.3mf,.stl,.g" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            </label>
            {info && (
              <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                <InfoRow k="Slicer" v={info.slicer} /><InfoRow k="Printtijd" v={info.printSeconds ? `${Math.floor(info.printSeconds / 3600)}u ${Math.round((info.printSeconds % 3600) / 60)}m` : null} />
                <InfoRow k="Filament totaal" v={info.totalGrams != null ? `${formatNum(info.totalGrams, 1)} g` : null} /><InfoRow k="Objecten" v={info.objectCount} />
                <InfoRow k="Afmetingen" v={info.dimensionsMm ? `${info.dimensionsMm.x} × ${info.dimensionsMm.y} × ${info.dimensionsMm.z} mm` : null} /><InfoRow k="Support" v={info.supportUsed == null ? null : info.supportUsed ? "Ja" : "Nee"} />
                {info.volumeCm3 != null && <InfoRow k="Volume (STL)" v={`${formatNum(info.volumeCm3)} cm³`} />}
                {info.filaments.map((f) => <InfoRow key={f.index} k={`Filament ${f.index}`} v={<span className="inline-flex items-center gap-1.5">{f.color && <span className="inline-block size-3 rounded-full border" style={{ background: f.color.slice(0, 7) }} />}{f.type} {f.grams != null ? `· ${formatNum(f.grams, 2)} g` : ""}</span>} />)}
                <div className="sm:col-span-2 space-y-1">{info.notes.map((n, i) => <p key={i} className="flex gap-1.5 text-xs text-muted"><Info className="mt-0.5 size-3 shrink-0" />{n}</p>)}</div>
              </div>
            )}
          </Card>

          <Card title="Materiaal" actions={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setFils([...fils, { label: `Filament ${fils.length + 1}`, material: "PLA", pricePerKg: "20", grams: "", supportGrams: "" }])}>Filament</Button>}>
            <div className="space-y-3">
              {fils.map((f, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-3 sm:grid-cols-12">
                  <Field label="Rol uit voorraad" className="col-span-2 sm:col-span-4">
                    <Select value={f.spool_id ?? ""} onChange={(e) => {
                      const s = spools.rows.find((x) => x.id === e.target.value);
                      setFils(fils.map((x, k) => k === i ? { ...x, spool_id: s?.id, label: s ? `${s.brand ?? ""} ${s.color_name ?? ""}`.trim() : x.label, material: s?.material ?? x.material, pricePerKg: s ? D(s.purchase_price).div(D(s.weight_g || 1000)).mul(1000).toFixed(2) : x.pricePerKg } : x));
                    }}>
                      <option value="">Handmatig</option>{spools.rows.map((s) => <option key={s.id} value={s.id}>{s.material} · {s.brand} {s.color_name} ({formatNum(s.remaining_g, 0)} g)</option>)}
                    </Select>
                  </Field>
                  <Field label="Materiaal" className="sm:col-span-2"><Select value={f.material} onChange={(e) => setFils(fils.map((x, k) => k === i ? { ...x, material: e.target.value } : x))}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
                  <Field label="€/kg" className="sm:col-span-2"><Input type="number" step="0.01" value={f.pricePerKg} onChange={(e) => setFils(fils.map((x, k) => k === i ? { ...x, pricePerKg: e.target.value } : x))} /></Field>
                  <Field label="Gram" className="sm:col-span-2"><Input type="number" step="0.1" value={f.grams} onChange={(e) => setFils(fils.map((x, k) => k === i ? { ...x, grams: e.target.value } : x))} /></Field>
                  <Field label="Support g" className="sm:col-span-1"><Input type="number" step="0.1" value={f.supportGrams} onChange={(e) => setFils(fils.map((x, k) => k === i ? { ...x, supportGrams: e.target.value } : x))} /></Field>
                  <div className="flex items-end justify-end sm:col-span-1">{fils.length > 1 && <button className="mb-2 text-muted hover:text-red-500" onClick={() => setFils(fils.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>}</div>
                </div>
              ))}
              <div className="grid gap-3 sm:grid-cols-2">
                {N("purgeGrams", "Purge- en kleurwisselafval", { suffix: "g", hint: "Bij meerkleurenprints: zie ‘flushed’ in het slice-overzicht." })}
                {N("failureRatePct", "Mislukte prints en verlies", { suffix: "%", hint: "Materiaal- en machinekost worden hiermee opgehoogd." })}
              </div>
            </div>
          </Card>

          <Card title="Machine">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Printer" className="sm:col-span-3"><Select value={printerId} onChange={(e) => setPrinterId(e.target.value)}><option value="">Handmatige gegevens</option>{printers.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
              {N("printH", "Printduur uren", { suffix: "u" })}{N("printM", "Printduur minuten", { suffix: "min" })}{N("printerPowerW", "Gem. stroomverbruik", { suffix: "W" })}
              {N("kwhPrice", "Elektriciteitsprijs", { suffix: "€/kWh", step: "0.001" })}{N("printerPurchasePrice", "Aankoopprijs printer", { suffix: "€" })}{N("printerLifetimeHours", "Afschrijving over", { suffix: "uur" })}
              {N("maintenancePerHour", "Onderhoud per uur", { suffix: "€", step: "0.01" })}{N("wearPerHour", "Slijtage onderdelen per uur", { suffix: "€", step: "0.01" })}
              <div className="flex items-end pb-2 text-sm text-muted">Machinekost: <strong className="num ml-1 text-fg">{formatEUR(r.machineCostPerHour)}/u</strong></div>
            </div>
          </Card>

          <Card title="Arbeid">
            <div className="grid gap-3 sm:grid-cols-4">
              {N("hourlyRate", "Uurtarief", { suffix: "€/u" })}{N("designMin", "Ontwerptijd", { suffix: "min", hint: "Per product" })}{N("prepMin", "Voorbereiding", { suffix: "min", hint: "Per print (slicen, plaat)" })}{N("postMin", "Nabewerking", { suffix: "min", hint: "Per print" })}
              {N("assemblyMin", "Montage", { suffix: "min", hint: "Per product" })}{N("cleanMin", "Schoonmaken", { suffix: "min", hint: "Per print" })}{N("packMin", "Verpakken", { suffix: "min", hint: "Per product" })}
            </div>
          </Card>

          <Card title="Aantallen & overige kosten">
            <div className="grid gap-3 sm:grid-cols-4">
              {N("piecesPerPrint", "Onderdelen in deze print", { step: "1", hint: "Hoeveel stuks liggen er op de plaat?" })}{N("partsPerProduct", "Onderdelen per product", { step: "1" })}
              {N("packaging", "Verpakking", { suffix: "€" })}{N("shippingCost", "Verzendkosten (eigen kost)", { suffix: "€" })}
              {N("licenseCost", "STL-licentie per stuk", { suffix: "€" })}{N("hardwareCost", "Magneten, schroeven…", { suffix: "€" })}{N("otherCost", "Overige bedrijfskosten", { suffix: "€" })}
            </div>
          </Card>

          <Card title="Verkoopkanaal & kosten">
            <div className="space-y-3">
              <Tabs value={v.channel} onChange={setChannel} tabs={[{ value: "direct", label: "Directe verkoop" }, { value: "etsy", label: "Etsy" }]} />
              <div className="grid gap-3 sm:grid-cols-4">
                {N("platformFeePct", "Platformkost (transactie)", { suffix: "%" })}{N("paymentFeePct", "Betaalkost", { suffix: "%" })}{N("paymentFeeFixed", "Vaste betaalkost", { suffix: "€" })}{N("listingFee", "Listingkost", { suffix: "€" })}
              </div>
              <p className="text-xs text-muted">Etsy-tarieven zijn aanpasbaar (Instellingen → Calculator). Gebruik bij voorkeur je werkelijke tarieven uit je Etsy-betaalrekening. Platform- en betaalkosten worden berekend op de prijs incl. btw.</p>
            </div>
          </Card>
        </div>

        <div className="space-y-5 xl:sticky xl:top-6 xl:self-start">
          <Card title="Gewenste winst">
            <div className="space-y-3">
              <Tabs value={v.targetMode} onChange={(m) => set("targetMode", m)} tabs={[{ value: "margin", label: "Winstmarge" }, { value: "markup", label: "Opslag" }, { value: "price", label: "Vaste prijs" }]} />
              <Field label={v.targetMode === "price" ? "Verkoopprijs excl. btw" : v.targetMode === "margin" ? "Winstmarge (% van verkoopprijs)" : "Opslag (% bovenop kostprijs)"}>
                <Input type="number" step="any" value={v.targetValue} onChange={(e) => set("targetValue", e.target.value)} />
              </Field>
              {v.targetMode !== "price" && <input type="range" min={0} max={v.targetMode === "margin" ? 80 : 300} value={Number(v.targetValue) || 0} onChange={(e) => set("targetValue", e.target.value)} className="w-full accent-[var(--brand)]" />}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Btw-tarief"><Select value={v.vatRate} onChange={(e) => set("vatRate", e.target.value)}>{org.vat_regime !== "normal" ? <option value="0">0% (vrijgesteld)</option> : ["21", "12", "6", "0"].map((x) => <option key={x} value={x}>{x}%</option>)}</Select></Field>
                <Field label="Prijs afronden"><Select value={v.roundTo} onChange={(e) => set("roundTo", e.target.value)}><option value="none">Niet</option><option value="0.99">op ,99</option><option value="0.50">op 0,50</option><option value="1.00">op hele euro</option><option value="0.10">op 0,10</option></Select></Field>
              </div>
              <p className="text-xs text-muted"><strong>Marge</strong> = winst ÷ verkoopprijs. <strong>Opslag</strong> = winst ÷ kostprijs. 40% marge ≈ 67% opslag.</p>
            </div>
          </Card>
          <Card title="Resultaat per product">
            {r.error ? <Notice tone="error">{r.error}</Notice> : (
              <div className="space-y-1.5 text-sm">
                <R k="Materiaal" v={formatEUR(r.materialCost.div(D(v.piecesPerPrint || 1)).mul(D(v.partsPerProduct || 1)))} sub={`${formatNum(r.materialGrams, 1)} g per print`} />
                <R k="Machine (stroom, afschrijving, onderhoud)" v={formatEUR(r.machineCost.div(D(v.piecesPerPrint || 1)).mul(D(v.partsPerProduct || 1)))} />
                <R k="Mislukte prints" v={formatEUR(r.failureSurcharge.div(D(v.piecesPerPrint || 1)).mul(D(v.partsPerProduct || 1)))} />
                <R k="Arbeid" v={formatEUR(r.laborCost)} sub={`${formatNum(r.laborMinutes, 0)} min`} />
                <R k="Overige kosten" v={formatEUR(r.otherCost)} />
                <div className="my-2 border-t border-line" />
                <R k="Totale productiekost per print" v={formatEUR(r.productionCostPerPrint)} />
                <R k="Kostprijs per onderdeel" v={formatEUR(r.costPerPart)} />
                <R k="Kostprijs per product" v={formatEUR(r.costPerProduct)} strong />
                <R k="Verkoopkosten (platform, betaling)" v={formatEUR(r.salesFees)} />
                <div className="my-2 border-t border-line" />
                <R k="Aanbevolen verkoopprijs excl. btw" v={formatEUR(r.priceExcl)} strong />
                <R k={`Btw ${v.vatRate}%`} v={formatEUR(r.vat)} />
                <div className="flex items-baseline justify-between rounded-lg bg-brand/10 px-3 py-2 text-brand"><span className="font-medium">Verkoopprijs incl. btw</span><span className="num text-xl font-bold">{formatEUR(r.priceIncl)}</span></div>
                <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                  <Mini k="Winst" v={formatEUR(r.profit)} tone={r.profit.lt(0) ? "red" : "green"} />
                  <Mini k="Marge" v={formatPct(r.marginPct)} />
                  <Mini k="Opslag" v={formatPct(r.markupPct)} />
                </div>
                <R k="Minimumprijs zonder verlies (excl. btw)" v={formatEUR(r.breakEvenExcl)} sub={`incl. btw ${formatEUR(r.breakEvenIncl)}`} />
              </div>
            )}
          </Card>
          <Card title="Gebruik deze prijs">
            <div className="grid gap-2">
              <Button icon={<Package className="size-4" />} onClick={() => setProductOpen(true)}>Opslaan als product</Button>
              <Button icon={<FileText className="size-4" />} onClick={async () => {
                await save();
                const number = await nextNumber(org.id, "Q");
                const q = await insertRow("quotes", org.id, { number, price_mode: "excl" });
                if (!q) return;
                await insertRow("quote_lines", org.id, { quote_id: q.id, ...lineFromCalc() });
                router.push(`/offertes/${q.id}`);
              }}>Nieuwe offerte met deze prijs</Button>
              <Button icon={<Receipt className="size-4" />} onClick={async () => {
                await save();
                const inv = await insertRow("invoices", org.id, { price_mode: "excl", due_date: dueDateFor(org), payable: 0, template: org.invoice_template });
                if (!inv) return;
                await insertRow("invoice_lines", org.id, { invoice_id: inv.id, ...lineFromCalc(), cost_price: r.costPerProduct.toFixed(4) });
                router.push(`/facturen/${inv.id}`);
              }}>Nieuwe factuur met deze prijs</Button>
            </div>
          </Card>
          <Field label="Naam berekening"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
      </div>
      <ProductModal open={productOpen} onClose={() => setProductOpen(false)} name={name} onSave={async (productId, newName) => {
        const cid = await save();
        const patch = { cost_price: r.costPerProduct.toFixed(4), sale_price: r.priceExcl.toFixed(4), vat_rate: v.vatRate, print_minutes: Number(input.printMinutes) || null, material: fils.map((f) => f.material).join(" + "), calculation_id: cid, weight_g: r.materialGrams.div(D(v.piecesPerPrint || 1)).mul(D(v.partsPerProduct || 1)).toFixed(1), ...(info?.dimensionsMm ? { length_mm: info.dimensionsMm.x, width_mm: info.dimensionsMm.y, height_mm: info.dimensionsMm.z } : {}) };
        if (productId) { await updateRow("products", productId, patch); toast.ok("Product bijgewerkt."); router.push(`/producten/${productId}`); }
        else { const p = await insertRow("products", org.id, { name: newName, ...patch }); if (p) { await updateRow("calculations", cid!, { product_id: p.id }); toast.ok("Product aangemaakt."); router.push(`/producten/${p.id}`); } }
      }} />
    </>
  );
}

function ProductModal({ open, onClose, name, onSave }: { open: boolean; onClose: () => void; name: string; onSave: (id: string | null, name: string) => void }) {
  const products = useList("products", { order: [["name", true]], enabled: open });
  const [pid, setPid] = useState("");
  const [n, setN] = useState(name);
  useEffect(() => setN(name), [name]);
  return (
    <Modal open={open} onClose={onClose} title="Opslaan als product" footer={<><Button onClick={onClose}>Annuleren</Button><Button variant="primary" onClick={() => { onSave(pid || null, n); onClose(); }}>Opslaan</Button></>}>
      <div className="space-y-4">
        <Field label="Bestaand product bijwerken"><Select value={pid} onChange={(e) => setPid(e.target.value)}><option value="">— Nieuw product —</option>{products.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        {!pid && <Field label="Productnaam"><Input value={n} onChange={(e) => setN(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

function InfoRow({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-2 rounded-md bg-panel2 px-3 py-1.5"><span className="text-muted">{k}</span><span className={v == null ? "text-xs italic text-amber-600" : "font-medium"}>{v ?? "niet gevonden – vul handmatig in"}</span></div>;
}
function R({ k, v, sub, strong }: { k: string; v: string; sub?: string; strong?: boolean }) {
  return <div className={cn("flex justify-between gap-3", strong && "font-semibold")}><span>{k}{sub && <span className="block text-xs font-normal text-muted">{sub}</span>}</span><span className="num">{v}</span></div>;
}
function Mini({ k, v, tone }: { k: string; v: string; tone?: "red" | "green" }) {
  return <div className="rounded-lg border border-line p-2"><div className="text-[11px] text-muted">{k}</div><div className={cn("num text-sm font-semibold", tone === "red" && "text-red-500", tone === "green" && "text-emerald-600")}>{v}</div></div>;
}

export default function CalculatorPage() { return <Suspense><Inner /></Suspense>; }
