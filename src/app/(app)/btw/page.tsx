"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useList } from "@/lib/data";
import { COUNTRIES } from "@/lib/types";
import { Button, Card, Notice, PageHeader, Select, Stat, Table, Td, Th } from "@/components/ui";
import { formatEUR } from "@/lib/core/money";
import { periodFor, inPeriod, vatSummary, vatReturn, salesTotals, toCsv } from "@/lib/reports";
import { downloadBlob } from "@/lib/pdf/render";

const CAT: Record<string, string> = { S: "Standaard", Z: "0%", E: "Vrijgesteld", AE: "Verlegd", K: "Intracommunautair", G: "Uitvoer", O: "Buiten toepassingsgebied" };

export default function VatPage() {
  const { org } = useApp();
  const [kind, setKind] = useState<"month" | "quarter" | "year">("quarter");
  const [offset, setOffset] = useState(0);
  const p = periodFor(kind, new Date(), offset);
  const inv = useList("invoices", { select: "id,doc_type,status,number,issue_date,vat_category,vat_breakdown,vat_decision,total_excl,total_vat,total_incl,marketplace_vat,source" });
  const exp = useList("expenses", { select: "id,date,category,amount_excl,vat_amount,amount_incl,status" });
  const invP = inv.rows.filter((i) => inPeriod(i.issue_date, p));
  const expP = exp.rows.filter((e) => inPeriod(e.date, p));
  const summary = vatSummary(invP);
  const ret = vatReturn(invP, expP);
  const sales = salesTotals(invP);
  const franchise = org?.vat_regime === "franchise";
  const ytdOss = salesTotals(inv.rows.filter((i) => inPeriod(i.issue_date, periodFor("year")) && ["eu_b2c_oss", "eu_b2c_be_vat"].includes(i.vat_decision?.scenario)));

  const exportCsv = () => {
    const rows: (string | number)[][] = [["Periode", p.label], [], ["Rooster", "Omschrijving", "Bedrag"], ...ret.grids.map((g) => [g.code, g.label, g.amount.toFixed(2).replace(".", ",")]), [], ["Saldo (te betalen + / terug te vorderen -)", "", ret.balance.toFixed(2).replace(".", ",")]];
    if (ret.oss.length) rows.push([], ["OSS-land", "Grondslag", "Btw"], ...ret.oss.map((o) => [o.country, o.taxable.toFixed(2).replace(".", ","), o.vat.toFixed(2).replace(".", ",")]));
    downloadBlob(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }), `btw-overzicht-${p.from}-${p.to}.csv`);
  };

  return (
    <>
      <PageHeader title="Btw-overzicht" subtitle="Verkopen en aankopen per periode" actions={<>
        <Button size="sm" variant="ghost" aria-label="Vorige" icon={<ChevronLeft className="size-4" />} onClick={() => setOffset(offset - 1)} />
        <Select className="w-32" value={kind} onChange={(e) => { setKind(e.target.value as "month"); setOffset(0); }}><option value="month">Maand</option><option value="quarter">Kwartaal</option><option value="year">Jaar</option></Select>
        <Button size="sm" variant="ghost" aria-label="Volgende" icon={<ChevronRight className="size-4" />} onClick={() => setOffset(offset + 1)} />
        <Button icon={<Download className="size-4" />} onClick={exportCsv}>CSV</Button></>} />
      <p className="-mt-3 mb-4 text-sm font-medium capitalize text-muted">{p.label} ({p.from} t.e.m. {p.to})</p>
      {franchise && <div className="mb-4"><Notice title="Vrijstellingsregeling kleine ondernemingen">Je rekent geen btw aan en dient geen periodieke btw-aangiftes in, maar je moet wel jaarlijks een klantenlisting indienen. Btw op aankopen is niet aftrekbaar. Je jaaromzet tot nu: {formatEUR(salesTotals(inv.rows.filter((i) => inPeriod(i.issue_date, periodFor("year")))).excl)} (drempel € 25.000).</Notice></div>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Verkopen excl. btw" value={formatEUR(sales.excl)} />
        <Stat label="Verschuldigde btw" value={formatEUR(ret.due)} />
        <Stat label="Aftrekbare btw" value={formatEUR(franchise ? 0 : ret.deductible)} sub={franchise ? "Niet aftrekbaar" : undefined} />
        <Stat label={ret.balance.gte(0) ? "Te betalen" : "Terug te vorderen"} value={formatEUR(franchise ? 0 : ret.balance.abs())} tone={ret.balance.gt(0) ? "warn" : undefined} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Verkopen per tarief" padded={false}>
          <Table><thead><tr><Th>Categorie</Th><Th className="text-right">Tarief</Th><Th className="text-right">Grondslag</Th><Th className="text-right">Btw</Th></tr></thead>
            <tbody>{summary.map((r) => <tr key={r.category + r.rate}><Td>{CAT[r.category] ?? r.category}</Td><Td className="num text-right">{Number(r.rate)}%</Td><Td className="num text-right">{formatEUR(r.taxable)}</Td><Td className="num text-right">{formatEUR(r.vat)}</Td></tr>)}
              {!summary.length && <tr><Td colSpan={4} className="py-6 text-center text-muted">Geen definitieve facturen in deze periode</Td></tr>}</tbody></Table>
        </Card>
        <Card title="Roosters btw-aangifte (indicatief)" padded={false}>
          <Table><thead><tr><Th>Rooster</Th><Th>Omschrijving</Th><Th className="text-right">Bedrag</Th></tr></thead>
            <tbody>{ret.grids.map((g) => <tr key={g.code}><Td className="font-mono">{g.code}</Td><Td className="text-xs">{g.label}</Td><Td className="num text-right">{formatEUR(g.amount)}</Td></tr>)}
              {!ret.grids.length && <tr><Td colSpan={3} className="py-6 text-center text-muted">Niets te tonen</Td></tr>}</tbody></Table>
        </Card>
        {ret.oss.length > 0 && <Card title="OSS (verkopen op afstand in de EU)" padded={false}>
          <Table><thead><tr><Th>Land</Th><Th className="text-right">Grondslag</Th><Th className="text-right">Btw</Th></tr></thead>
            <tbody>{ret.oss.map((o) => <tr key={o.country}><Td>{COUNTRIES[o.country] ?? o.country}</Td><Td className="num text-right">{formatEUR(o.taxable)}</Td><Td className="num text-right">{formatEUR(o.vat)}</Td></tr>)}</tbody></Table>
          <p className="p-3 text-xs text-muted">Deze verkopen horen niet in je Belgische aangifte maar in je kwartaalaangifte via het OSS-portaal.</p>
        </Card>}
        <Card title="Etsy en marktplaatsen">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted">Door Etsy geïnde btw (niet door jou af te dragen)</span><span className="num font-medium">{formatEUR(sales.marketplaceVat)}</span></div>
            <div className="flex justify-between"><span className="text-muted">EU-afstandsverkopen dit jaar (drempel € 10.000)</span><span className="num font-medium">{formatEUR(ytdOss.excl)}</span></div>
            <p className="text-xs text-muted">Btw die Etsy zelf int en afdraagt (bv. voor het VK) wordt apart gehouden en telt niet mee in je eigen verschuldigde btw.</p>
          </div>
        </Card>
      </div>
      {ret.notInReturn.length > 0 && !franchise && <p className="mt-4 text-xs text-muted">{ret.notInReturn.length} vrijgestelde documenten zijn niet in de roosters opgenomen.</p>}
      <div className="mt-6"><Notice tone="warn" title="Geen officiële aangifte">Dit overzicht is een hulpmiddel op basis van je facturen en uitgaven. Laat je btw-aangifte altijd controleren door je boekhouder en dien ze in via Intervat. Roostertoewijzing van aankopen is een schatting per categorie.</Notice></div>
    </>
  );
}
