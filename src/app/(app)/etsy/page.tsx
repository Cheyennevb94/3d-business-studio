"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw, ShoppingBag, Upload, Link2, Unlink } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useList, insertRow } from "@/lib/data";
import { useOrgEditor } from "@/lib/use-org-editor";
import { ORDER_STATUS } from "@/lib/types";
import { Badge, Button, Card, Checkbox, Notice, PageHeader, Stat, Table, Td, Th, toast, SaveIndicator } from "@/components/ui";
import { fdate } from "@/components/list-tools";
import { D, formatEUR } from "@/lib/core/money";
import { periodFor, inPeriod } from "@/lib/reports";
import { parseCsv, etsyCsvToReceipts } from "@/lib/core/etsy-csv";

function countryIso() {
  const map = new Map<string, string>();
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    const nl = new Intl.DisplayNames(["nl"], { type: "region" });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) { const cc = String.fromCharCode(a, b); try { const n = dn.of(cc); if (n && n !== cc) map.set(n.toLowerCase(), cc); const n2 = nl.of(cc); if (n2 && n2 !== cc) map.set(n2.toLowerCase(), cc); } catch { /* */ } }
  } catch { /* */ }
  map.set("united states", "US"); map.set("the netherlands", "NL");
  return (name: string) => (name.length === 2 ? name.toUpperCase() : map.get(name.toLowerCase()) ?? null);
}

function Inner() {
  const { org, canWrite, role } = useApp();
  const admin = role === "owner" || role === "admin";
  const params = useSearchParams();
  const { org: eo, update, state } = useOrgEditor();
  const integ = useList("integrations", { filters: [["provider", "eq", "etsy"]], realtime: false });
  const orders = useList("orders", { filters: [["source", "eq", "etsy"]], order: [["created_at", false]], limit: 200 });
  const fees = useList("etsy_fees", { order: [["date", false]] });
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cfg = integ.rows[0];
  const connected = cfg?.status === "connected";
  useEffect(() => { fetch("/api/etsy/status").then((r) => r.json()).then((j) => setConfigured(j.configured)); }, []);
  const autoSynced = useRef(false);
  useEffect(() => {
    if (autoSynced.current || !connected || !canWrite || org?.automations?.etsy_import === false) return;
    if (cfg.last_sync_at && Date.now() - new Date(cfg.last_sync_at).getTime() < 15 * 60000) return;
    autoSynced.current = true;
    sync("orders");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);
  useEffect(() => { const s = params.get("status"); if (s) s === "verbonden" ? toast.ok("Etsy is verbonden.") : toast.error(s); }, [params]);

  const p = periodFor("month");
  const feesM = fees.rows.filter((f) => inPeriod(f.date, p));
  const feeByType = new Map<string, ReturnType<typeof D>>();
  feesM.forEach((f) => feeByType.set(f.fee_type, (feeByType.get(f.fee_type) ?? D(0)).plus(D(f.amount))));
  const ordersM = orders.rows.filter((o) => inPeriod(o.created_at, p) && o.status !== "cancelled");
  const revM = ordersM.reduce((a, o) => a.plus(D(o.total_incl)), D(0));
  const feeM = feesM.reduce((a, f) => a.plus(D(f.amount)), D(0));

  const sync = async (what: string) => {
    setBusy(what);
    const res = await fetch("/api/etsy/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: org!.id, what }) });
    const j = await res.json(); setBusy(null);
    if (!res.ok) return toast.error(j.error);
    toast.ok(`Gesynchroniseerd: ${j.orders} nieuwe bestellingen, ${j.updated} bijgewerkt, ${j.fees} kostenlijnen, ${j.listings} nieuwe producten.`);
    if (j.errors?.length) toast.error(`${j.errors.length} fouten, bv. ${j.errors[0]}`);
    orders.reload(); fees.reload(); integ.reload();
  };
  const importCsv = async (f: File) => {
    setBusy("csv");
    try {
      const receipts = etsyCsvToReceipts(parseCsv(await f.text()), countryIso());
      if (!receipts.length) throw new Error("Geen bestellingen gevonden. Gebruik de export ‘Sold Order Items’ of ‘Sold Orders’.");
      const res = await fetch("/api/etsy/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: org!.id, receipts, createInvoiceDraft: org?.etsy_settings?.auto_invoice_drafts !== false }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      toast.ok(`${j.created} bestellingen geïmporteerd, ${j.existing} bestonden al.`);
      if (j.errors?.length) toast.error(`${j.errors.length} fouten, bv. ${j.errors[0]}`);
      orders.reload();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(null);
  };
  const bookFees = async () => {
    if (!feeM.gt(0)) return toast.info("Geen Etsy-kosten deze maand.");
    const e = await insertRow("expenses", org!.id, { date: p.to, supplier_name: "Etsy Ireland UC", category: "etsy", description: `Etsy-kosten ${p.label}: ${[...feeByType.entries()].map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ")}`, amount_excl: feeM.toFixed(2), vat_amount: "0.00", amount_incl: feeM.toFixed(2), vat_rate: 0, payment_method: "etsy", status: "confirmed" });
    if (e) toast.ok("Geboekt als uitgave. Etsy-facturen voor kosten: controleer met je boekhouder of verlegging van btw van toepassing is.");
  };

  return (
    <>
      <PageHeader title="Etsy" subtitle={connected ? `Verbonden met ${cfg.config?.shop_name ?? "je shop"}${cfg.last_sync_at ? ` · laatst gesynchroniseerd ${new Date(cfg.last_sync_at).toLocaleString("nl-BE")}` : ""}` : "Niet verbonden"}
        actions={<>{connected && canWrite && <Button variant="primary" icon={<RefreshCw className="size-4" />} loading={busy === "all"} onClick={() => sync("all")}>Nu synchroniseren</Button>}
          {canWrite && <><Button icon={<Upload className="size-4" />} loading={busy === "csv"} onClick={() => fileRef.current?.click()}>CSV importeren</Button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ""; }} /></>}</>} />
      {!connected && (
        <div className="mb-5 grid gap-5 lg:grid-cols-2">
          <Card title="Koppelen met de officiële Etsy API">
            {configured === false ? (
              <Notice tone="warn" title="Wacht op Etsy-app-goedkeuring">Om te koppelen is een Etsy-ontwikkelaarsapp nodig (gratis, aan te vragen op etsy.com/developers). Zodra je de keystring en shared secret hebt, worden ze veilig op de server ingesteld en kan je hier koppelen. Callback-URL: <code className="break-all">{typeof window !== "undefined" ? `${location.origin}/api/etsy/callback` : ""}</code></Notice>
            ) : (
              <><p className="text-sm">Je wordt doorgestuurd naar Etsy om toegang te geven. We vragen enkel leesrechten op bestellingen en listings, plus het doorsturen van trackingcodes.</p>
                {admin && <a href={`/api/etsy/connect?org=${org?.id}`}><Button className="mt-3" variant="primary" icon={<Link2 className="size-4" />} disabled={!configured}>Verbinden met Etsy</Button></a>}</>
            )}
          </Card>
          <Card title="Zonder koppeling">
            <p className="text-sm">De app werkt ook zonder Etsy-koppeling. Download in Etsy via <em>Shop Manager → Instellingen → Opties → Gegevens downloaden</em> de CSV ‘Orders’ (artikels of bestellingen) en importeer die hier. Bestellingen worden niet dubbel aangemaakt.</p>
          </Card>
        </div>
      )}
      {cfg?.last_error && <div className="mb-4"><Notice tone="error" title="Laatste fout">{cfg.last_error}</Notice></div>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Etsy-omzet ${p.label}`} value={formatEUR(revM)} sub={`${ordersM.length} bestellingen (incl. btw/verzending)`} />
        <Stat label="Etsy-kosten" value={formatEUR(feeM)} sub={revM.gt(0) ? `${feeM.div(revM).mul(100).toFixed(1)}% van omzet` : undefined} />
        <Stat label="Na Etsy-kosten" value={formatEUR(revM.minus(feeM))} />
        <Stat label="Open Etsy-bestellingen" value={orders.rows.filter((o) => !["shipped", "delivered", "cancelled"].includes(o.status)).length} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Etsy-bestellingen" className="lg:col-span-2" padded={false}>
          <Table><thead><tr><Th>Datum</Th><Th>Bestelling</Th><Th>Status</Th><Th className="text-right">Totaal</Th><Th className="hidden text-right sm:table-cell">Kosten</Th></tr></thead>
            <tbody>{orders.rows.slice(0, 50).map((o) => { const st = ORDER_STATUS.find((s) => s.value === o.status); return (
              <tr key={o.id}><Td>{fdate(o.created_at)}</Td><Td><Link href={`/bestellingen/${o.id}`} className="font-medium text-brand">{o.number}</Link> <span className="text-xs text-muted">#{o.etsy_receipt_id}</span><div className="max-w-xs truncate text-xs text-muted">{o.title}</div></Td>
                <Td><Badge tone={st?.tone}>{st?.label}</Badge></Td><Td className="num text-right">{formatEUR(o.total_incl)}</Td><Td className="num hidden text-right sm:table-cell">{formatEUR(o.etsy_fees)}</Td></tr>); })}
              {!orders.rows.length && <tr><Td colSpan={5} className="py-8 text-center text-muted"><ShoppingBag className="mx-auto mb-2 size-6" />Nog geen Etsy-bestellingen</Td></tr>}</tbody></Table>
        </Card>
        <div className="space-y-5">
          <Card title={`Kosten ${p.label}`} actions={canWrite && <Button size="sm" onClick={bookFees}>Boeken als uitgave</Button>}>
            <ul className="space-y-1 text-sm">{[...feeByType.entries()].map(([k, v]) => <li key={k} className="flex justify-between"><span className="text-muted">{k}</span><span className="num">{formatEUR(v)}</span></li>)}
              {!feeByType.size && <li className="text-muted">Geen kosten. Kosten komen uit je Etsy-betaalrekening (ledger) bij synchronisatie.</li>}</ul>
          </Card>
          {eo && admin && <Card title="Instellingen" actions={<SaveIndicator state={state} />}>
            <div className="space-y-3">
              <Checkbox label="Conceptfactuur maken per bestelling" hint="Btw moet je per factuur bevestigen; er wordt niets automatisch definitief gemaakt of verstuurd." checked={eo.etsy_settings?.auto_invoice_drafts !== false} onChange={(b) => update({ etsy_settings: { ...eo.etsy_settings, auto_invoice_drafts: b } })} />
              <Checkbox label="Nieuwe Etsy-listings als product toevoegen" checked={eo.etsy_settings?.import_listings !== false} onChange={(b) => update({ etsy_settings: { ...eo.etsy_settings, import_listings: b } })} />
              {connected && <div className="flex flex-wrap gap-2 pt-2"><Button size="sm" loading={busy === "listings"} onClick={() => sync("listings")}>Producten ophalen</Button><Button size="sm" loading={busy === "fees"} onClick={() => sync("fees")}>Kosten ophalen</Button>
                <Button size="sm" variant="ghost" icon={<Unlink className="size-4" />} onClick={async () => { await fetch("/api/etsy/disconnect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: org!.id }) }); integ.reload(); toast.ok("Etsy ontkoppeld."); }}>Ontkoppelen</Button></div>}
            </div>
          </Card>}
          <p className="text-xs text-muted">Btw die Etsy int en zelf afdraagt (bv. VK, Noorwegen) wordt apart gehouden op de factuur en niet als jouw btw geteld. Trackingcodes worden pas naar Etsy gestuurd als je dat bij een bestelling uitdrukkelijk kiest.</p>
        </div>
      </div>
    </>
  );
}
export default function EtsyPage() { return <Suspense><Inner /></Suspense>; }
