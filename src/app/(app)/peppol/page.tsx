"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { useEffect, useState } from "react";
import { Send, Inbox, Search, Copy } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useList, insertRow, updateRow } from "@/lib/data";
import { Badge, Button, Card, Field, Input, Modal, Notice, PageHeader, Table, Tabs, Td, Th, toast, Checkbox } from "@/components/ui";
import { fdate } from "@/components/list-tools";
import { checkPeppol } from "@/components/customer-form";
import { formatEUR } from "@/lib/core/money";

export default function PeppolPage() {
  const { org, role } = useApp();
  const admin = role === "owner" || role === "admin";
  const [tab, setTab] = useState<"out" | "in" | "settings" | "check">("out");
  const integ = useList("integrations", { filters: [["provider", "eq", "peppol"]], realtime: false });
  const msgs = useList("peppol_messages", { filters: [["direction", "eq", "out"]], order: [["created_at", false]] });
  const inbox = useList("inbound_documents", { order: [["created_at", false]] });
  const cfg = integ.rows[0];
  const connected = cfg?.status === "connected";
  return (
    <>
      <PageHeader title="Peppol e-facturatie" subtitle={connected ? `Verbonden met ${cfg.config?.provider_name || "je provider"}` : "Nog geen access point gekoppeld"} />
      {!connected && <div className="mb-4"><Notice tone="warn" title="Wacht op je Peppol-provider">
        Sinds 1 januari 2026 moeten Belgische btw-plichtigen B2B-facturen elektronisch via Peppol versturen en kunnen ontvangen. Daarvoor heb je een erkend Peppol Access Point nodig (bv. via je boekhoudsoftware of een provider zoals Billit, e-invoice.be of Peppyrus; sommige zijn gratis voor kleine volumes). Zodra je een API-sleutel hebt, vul je die in bij ‘Instellingen’. Tot dan kan je bij elke factuur een geldig UBL-bestand (Peppol BIS 3.0) downloaden.
      </Notice></div>}
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: "out", label: "Verzonden" }, { value: "in", label: "Ontvangen" }, { value: "check", label: "Ontvanger controleren" }, ...(admin ? [{ value: "settings" as const, label: "Instellingen" }] : [])]} /></div>
      {tab === "out" && <Outbox rows={msgs.rows} />}
      {tab === "in" && <InboxView rows={inbox.rows} reload={inbox.reload} />}
      {tab === "check" && <Checker />}
      {tab === "settings" && admin && <Settings cfg={cfg} orgId={org!.id} defaultSender={org?.enterprise_number ? `0208:${String(org.enterprise_number).replace(/\D/g, "")}` : ""} reload={integ.reload} />}
    </>
  );
}

function Outbox({ rows }: { rows: any[] }) {
  if (!rows.length) return <Card><p className="text-sm text-muted">Nog niets verzonden. Open een definitieve factuur en kies ‘Verzenden via Peppol’.</p></Card>;
  return (
    <Table><thead><tr><Th>Datum</Th><Th>Factuur</Th><Th>Status</Th><Th className="hidden md:table-cell">Detail</Th></tr></thead>
      <tbody>{rows.map((m) => <tr key={m.id}><Td>{new Date(m.created_at).toLocaleString("nl-BE")}</Td><Td>{m.invoice_id ? <Link className="text-brand" href={`/facturen/${m.invoice_id}`}>openen</Link> : "—"}</Td>
        <Td><Badge tone={["delivered", "accepted", "OK"].includes(m.status) ? "green" : m.status === "error" || m.status === "rejected" ? "red" : "blue"}>{m.status}</Badge></Td><Td className="hidden max-w-md truncate text-xs md:table-cell">{m.detail}</Td></tr>)}</tbody></Table>
  );
}

function InboxView({ rows, reload }: { rows: any[]; reload: () => void }) {
  const { org, canWrite } = useApp();
  const [sel, setSel] = useState<any>(null);
  const book = async (d: any) => {
    const u = d.parsed ?? {};
    const sgn = u.kind === "credit_note" ? -1 : 1;
    const exp = await insertRow("expenses", org!.id, { date: d.issue_date ?? new Date().toISOString().slice(0, 10), supplier_name: d.sender_name, supplier_vat: u.supplierVat ?? null, invoice_number: d.number, category: "other",
      description: `Peppol-factuur ${d.number ?? ""}`, amount_excl: (sgn * Number(u.totalExcl ?? 0)).toFixed(2), vat_amount: (sgn * Number(u.totalVat ?? 0)).toFixed(2), amount_incl: (sgn * Number(u.totalIncl ?? d.total_incl ?? 0)).toFixed(2), inbound_document_id: d.id, status: "confirmed" });
    if (exp && (await updateRow("inbound_documents", d.id, { status: "booked", expense_id: exp.id }))) { toast.ok("Geboekt als uitgave. Kies nog de juiste categorie bij Uitgaven."); reload(); setSel(null); }
  };
  if (!rows.length) return <Card><p className="text-sm text-muted">Nog geen ontvangen e-facturen. Inkomende Peppol-facturen verschijnen hier automatisch zodra je provider gekoppeld is. Een UBL-bestand dat je per mail kreeg, importeer je bij Uitgaven.</p></Card>;
  return (
    <>
      <Table><thead><tr><Th>Ontvangen</Th><Th>Leverancier</Th><Th>Nummer</Th><Th className="text-right">Bedrag</Th><Th>Status</Th></tr></thead>
        <tbody>{rows.map((d) => <tr key={d.id} className="cursor-pointer hover:bg-panel2/60" onClick={() => setSel(d)}><Td>{fdate(d.created_at)}</Td><Td className="font-medium">{d.sender_name}</Td><Td>{d.number}</Td><Td className="num text-right">{formatEUR(d.total_incl)}</Td>
          <Td><Badge tone={d.status === "booked" ? "green" : d.status === "rejected" ? "red" : "blue"}>{({ new: "Nieuw", booked: "Geboekt", rejected: "Geweigerd" } as any)[d.status]}</Badge> {d.source === "peppol" && <Badge tone="violet">Peppol</Badge>}</Td></tr>)}</tbody></Table>
      <Modal wide open={!!sel} onClose={() => setSel(null)} title={`${sel?.sender_name ?? ""} ${sel?.number ?? ""}`} footer={sel && canWrite && sel.status === "new" ? <><Button onClick={async () => { if (await updateRow("inbound_documents", sel.id, { status: "rejected" })) { reload(); setSel(null); } }}>Markeren als geweigerd</Button><Button variant="primary" onClick={() => book(sel)}>Boeken als uitgave</Button></> : undefined}>
        {sel && <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2"><span className="text-muted">Datum</span><span>{fdate(sel.issue_date)}</span><span className="text-muted">Vervaldatum</span><span>{fdate(sel.due_date)}</span><span className="text-muted">Btw-nr.</span><span>{sel.parsed?.supplierVat ?? "—"}</span><span className="text-muted">Te betalen</span><span className="num font-medium">{formatEUR(sel.total_incl)}</span><span className="text-muted">Mededeling</span><span>{sel.parsed?.paymentReference ?? "—"}</span><span className="text-muted">IBAN</span><span>{sel.parsed?.iban ?? "—"}</span></div>
          {sel.parsed?.lines?.length > 0 && <Table><thead><tr><Th>Omschrijving</Th><Th className="text-right">Aantal</Th><Th className="text-right">Btw</Th><Th className="text-right">Netto</Th></tr></thead><tbody>{sel.parsed.lines.map((l: any, i: number) => <tr key={i}><Td>{l.name}</Td><Td className="num text-right">{l.quantity}</Td><Td className="num text-right">{l.vatRate}%</Td><Td className="num text-right">{formatEUR(l.net)}</Td></tr>)}</tbody></Table>}
        </div>}
      </Modal>
    </>
  );
}

function Checker() {
  const [id, setId] = useState("0208:");
  const [res, setRes] = useState<{ found: boolean; name?: string | null; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Staat een klant op Peppol?">
      <div className="flex max-w-lg gap-2"><Input value={id} onChange={(e) => setId(e.target.value)} placeholder="0208:0123456789" /><Button icon={<Search className="size-4" />} loading={busy} onClick={async () => { setBusy(true); setRes(await checkPeppol(id.replace(/\./g, ""))); setBusy(false); }}>Controleren</Button></div>
      <p className="mt-2 text-xs text-muted">Belgische ondernemingen: 0208 gevolgd door het ondernemingsnummer (10 cijfers). Bron: openbare Peppol Directory.</p>
      {res && <div className="mt-3">{res.error ? <Notice tone="error">{res.error}</Notice> : res.found ? <Notice tone="ok">Gevonden{res.name ? `: ${res.name}` : ""}. Deze ontvanger kan e-facturen ontvangen.</Notice> : <Notice tone="warn">Niet gevonden in de Peppol Directory. Niet elke deelnemer is daar zichtbaar; vraag het eventueel na bij je klant.</Notice>}</div>}
    </Card>
  );
}

function Settings({ cfg, orgId, defaultSender, reload }: { cfg: any; orgId: string; defaultSender: string; reload: () => void }) {
  const c = cfg?.config ?? {};
  const [v, setV] = useState({ providerName: c.provider_name ?? "", sendUrl: c.send_url ?? "", authHeader: c.auth_header ?? "Authorization", authPrefix: c.auth_prefix ?? "Bearer ", senderId: c.sender_id || defaultSender, apiKey: "", testMode: !!c.test_mode });
  const [busy, setBusy] = useState(false);
  const [hook, setHook] = useState<string>("");
  useEffect(() => { if (c.webhook_token) setHook(`${location.origin}/api/webhooks/peppol?org=${orgId}&token=${c.webhook_token}`); }, [c.webhook_token, orgId]);
  const save = async () => {
    setBusy(true);
    const res = await fetch("/api/peppol/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId, ...v }) });
    const j = await res.json(); setBusy(false);
    if (!res.ok) return toast.error(j.error);
    toast.ok("Peppol-instellingen opgeslagen."); setV({ ...v, apiKey: "" }); setHook(`${location.origin}/api/webhooks/peppol?org=${orgId}&token=${j.webhookToken}`); reload();
  };
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Access point-provider">
        <div className="grid gap-4">
          <Field label="Naam provider"><Input value={v.providerName} onChange={(e) => setV({ ...v, providerName: e.target.value })} placeholder="bv. Billit, e-invoice.be…" /></Field>
          <Field label="Verzend-URL (API-endpoint voor UBL)" hint="Te vinden in de API-documentatie van je provider. Moet https zijn."><Input value={v.sendUrl} onChange={(e) => setV({ ...v, sendUrl: e.target.value })} placeholder="https://…" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Authenticatie-header"><Input value={v.authHeader} onChange={(e) => setV({ ...v, authHeader: e.target.value })} /></Field>
            <Field label="Voorvoegsel"><Input value={v.authPrefix} onChange={(e) => setV({ ...v, authPrefix: e.target.value })} /></Field>
          </div>
          <Field label="API-sleutel" hint="Versleuteld opgeslagen (AES-256), enkel server-side gebruikt."><Input type="password" value={v.apiKey} onChange={(e) => setV({ ...v, apiKey: e.target.value })} placeholder={cfg?.secret_enc ? "•••••• (opgeslagen)" : ""} /></Field>
          <Field label="Jouw Peppol-ID"><Input value={v.senderId} onChange={(e) => setV({ ...v, senderId: e.target.value })} /></Field>
          <Checkbox label="Testomgeving van de provider" checked={v.testMode} onChange={(b) => setV({ ...v, testMode: b })} />
          <div className="flex gap-2"><Button variant="primary" loading={busy} onClick={save}>Opslaan</Button>
            {cfg?.status === "connected" && <Button onClick={async () => { await fetch("/api/peppol/settings", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId }) }); toast.ok("Ontkoppeld."); reload(); }}>Ontkoppelen</Button>}</div>
          {cfg?.last_error && <Notice tone="error" title="Laatste fout">{cfg.last_error}</Notice>}
        </div>
      </Card>
      <Card title="Webhook (status en inkomende facturen)">
        {hook ? <>
          <p className="text-sm">Geef deze URL op bij je provider voor statusmeldingen en inkomende documenten:</p>
          <div className="mt-2 flex gap-2"><Input readOnly value={hook} className="font-mono text-xs" /><Button aria-label="Kopiëren" icon={<Copy className="size-4" />} onClick={() => { navigator.clipboard.writeText(hook); toast.ok("Gekopieerd."); }} /></div>
          <p className="mt-3 text-xs text-muted">Formaat: JSON <code>{`{"type":"status","messageId":"…","status":"delivered"}`}</code> of <code>{`{"type":"inbound","messageId":"…","sender":"0208:…","xml":"<Invoice…>"}`}</code>, of rechtstreeks UBL-XML. Elke provider werkt anders: als je provider een ander formaat gebruikt, is een kleine aanpassing van de koppeling nodig.</p>
        </> : <p className="text-sm text-muted">De webhook-URL verschijnt na het opslaan.</p>}
        <div className="mt-4 flex items-center gap-2 text-sm"><Send className="size-4" /> Verzenden <Inbox className="ml-3 size-4" /> Ontvangen</div>
      </Card>
    </div>
  );
}
