"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Download, FlaskConical, ShieldCheck, Trash2 } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useOrgEditor } from "@/lib/use-org-editor";
import { useList, insertRow, updateRow, deleteRow } from "@/lib/data";
import { auth, db, api } from "@/lib/db/client";
import { updatePassword } from "firebase/auth";
import { Badge, Button, Card, Checkbox, Field, Input, Notice, PageHeader, SaveIndicator, Select, Table, Td, Th, Tabs, toast } from "@/components/ui";
import { BrandSection, CalcDefaultsSection, CompanySection, PaymentSection, TextsSection, VatSection } from "@/components/settings-sections";
import { createDemoOrg } from "@/lib/demo";
import { downloadBlob } from "@/lib/pdf/render";
import { fdate } from "@/components/list-tools";
import { customerName } from "@/lib/types";

type Tab = "bedrijf" | "btw" | "betaling" | "huisstijl" | "teksten" | "calculator" | "automatisering" | "integraties" | "gebruikers" | "privacy" | "demo" | "account";

const AUTOMATIONS: { key: string; label: string; hint: string }[] = [
  { key: "auto_vat", label: "Btw automatisch bepalen", hint: "Bijzondere regelingen vragen altijd je bevestiging." },
  { key: "auto_stock_on_print", label: "Filamentvoorraad bijwerken bij afgeronde printopdrachten", hint: "Trekt het geregistreerde verbruik af van de gekozen rol." },
  { key: "low_stock_warnings", label: "Waarschuwen bij lage voorraad", hint: "Op het dashboard, voor filament en verpakkingen/onderdelen met een minimum." },
  { key: "maintenance_warnings", label: "Waarschuwen voor printeronderhoud", hint: "Op basis van printuren sinds het laatste onderhoud." },
  { key: "prepare_reminders", label: "Betalingsherinneringen voorbereiden", hint: "Vervallen facturen verschijnen op het dashboard. Versturen gebeurt pas na jouw klik." },
  { key: "recurring_invoices", label: "Terugkerende facturen als concept aanmaken", hint: "Op de vervaldatum verschijnt een concept; jij maakt het definitief." },
  { key: "etsy_import", label: "Etsy-bestellingen importeren bij openen van de Etsy-pagina", hint: "Vereist een actieve Etsy-koppeling." },
];

function SettingsInner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "bedrijf");
  const { org, update, state } = useOrgEditor();
  const { role, orgs, switchOrg, user } = useApp();
  const [busy, setBusy] = useState(false);
  if (!org) return null;
  const isAdmin = role === "owner" || role === "admin";
  const demo = orgs.find((o) => o.org.is_demo);

  return (
    <>
      <PageHeader title="Instellingen" subtitle="Eenmalig invullen: alles wordt automatisch op je documenten gebruikt." actions={<SaveIndicator state={state} />} />
      <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={[
        { value: "bedrijf", label: "Bedrijf" }, { value: "btw", label: "Btw" }, { value: "betaling", label: "Betaling" }, { value: "huisstijl", label: "Huisstijl" },
        { value: "teksten", label: "Teksten & voorwaarden" }, { value: "calculator", label: "Calculator" }, { value: "automatisering", label: "Automatiseringen" },
        { value: "integraties", label: "Integraties" }, { value: "gebruikers", label: "Gebruikers" }, { value: "privacy", label: "Privacy & back-up" }, { value: "demo", label: "Demomodus" }, { value: "account", label: "Account" },
      ]} /></div>
      {!isAdmin && <div className="mb-4"><Notice tone="warn">Je hebt geen beheerdersrechten: wijzigingen worden niet opgeslagen.</Notice></div>}

      {tab === "bedrijf" && <Card><CompanySection org={org} update={update} /></Card>}
      {tab === "btw" && <Card><VatSection org={org} update={update} /></Card>}
      {tab === "betaling" && <Card><PaymentSection org={org} update={update} /></Card>}
      {tab === "huisstijl" && <Card><BrandSection org={org} update={update} /></Card>}
      {tab === "teksten" && <Card><TextsSection org={org} update={update} /></Card>}
      {tab === "calculator" && <Card><CalcDefaultsSection org={org} update={update} /></Card>}
      {tab === "automatisering" && (
        <div className="space-y-5">
          <Card title="Automatiseringen">
            <div className="space-y-4">
              {AUTOMATIONS.map((a) => <Checkbox key={a.key} label={a.label} hint={a.hint} checked={org.automations?.[a.key] !== false} onChange={(b) => update({ automations: { ...org.automations, [a.key]: b } })} />)}
              <Notice>Definitieve facturen, herinneringen en andere externe berichten worden nooit automatisch verstuurd. Nummering, btw- en prijsberekeningen gebeuren altijd automatisch.</Notice>
            </div>
          </Card>
          <RecurringCard />
        </div>
      )}
      {tab === "integraties" && <IntegrationsTab />}
      {tab === "gebruikers" && <UsersTab />}
      {tab === "privacy" && <PrivacyTab />}
      {tab === "demo" && (
        <Card title="Demomodus">
          <div className="space-y-4 text-sm">
            <p>De demomodus is een volledig aparte omgeving met fictieve klanten, offertes, facturen (nummers beginnen met DEMO-), printers en voorraad. Je echte gegevens worden nooit gemengd of gewijzigd.</p>
            {demo ? (
              <Button variant="accent" icon={<FlaskConical className="size-4" />} onClick={() => switchOrg(org.is_demo ? orgs.find((o) => !o.org.is_demo)!.org.id : demo.org.id)}>{org.is_demo ? "Terug naar mijn bedrijf" : "Open de demomodus"}</Button>
            ) : (
              <Button variant="accent" loading={busy} icon={<FlaskConical className="size-4" />} onClick={async () => {
                setBusy(true);
                try { const id = await createDemoOrg(); toast.ok("Demo-omgeving aangemaakt."); await switchOrg(id); window.location.href = "/"; }
                catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
              }}>Demo-omgeving aanmaken</Button>
            )}
          </div>
        </Card>
      )}
      {tab === "account" && (
        <Card title="Account">
          <div className="max-w-md space-y-4">
            <p className="text-sm">Aangemeld als <strong>{user?.email}</strong></p>
            <ChangePassword />
          </div>
        </Card>
      )}
    </>
  );
}

function ChangePassword() {
  const [pw, setPw] = useState("");
  return (
    <div className="flex gap-2">
      <Input type="password" placeholder="Nieuw wachtwoord (min. 10 tekens)" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
      <Button onClick={async () => {
        if (pw.length < 10) return toast.error("Minstens 10 tekens.");
        try { await updatePassword(auth().currentUser!, pw); toast.ok("Wachtwoord gewijzigd."); setPw(""); }
        catch (e) { toast.error((e as { code?: string }).code === "auth/requires-recent-login" ? "Meld je opnieuw aan en probeer het daarna opnieuw." : (e as Error).message); }
      }}>Wijzigen</Button>
    </div>
  );
}

function RecurringCard() {
  const { org } = useApp();
  const { rows, reload } = useList("recurring_invoices", { order: [["next_date", true]] });
  const customers = useList("customers", { filters: [["archived", "eq", false]] });
  const invoices = useList("invoices", { filters: [["status", "neq", "draft"]], select: "id,number,customer_snapshot,doc_type", order: [["issue_date", false]], limit: 200 });
  const [src, setSrc] = useState("");
  return (
    <Card title="Terugkerende facturen">
      <p className="mb-3 text-sm text-muted">Kies een bestaande factuur als sjabloon. Op de volgende datum maakt de app automatisch een concept aan (bij het openen van de app); jij controleert en maakt het definitief.</p>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <Select value={src} onChange={(e) => setSrc(e.target.value)}><option value="">Kies sjabloonfactuur…</option>{invoices.rows.filter((i) => i.doc_type === "invoice").map((i) => <option key={i.id} value={i.id}>{i.number} – {i.customer_snapshot?.name}</option>)}</Select>
        <Button onClick={async () => {
          if (!src || !org) return;
          const sb = db();
          const { data: inv } = await sb.from("invoices").select("*").eq("id", src).single();
          const { data: lines } = await sb.from("invoice_lines").select("name,description,quantity,unit_price,discount_type,discount_value,vat_rate,product_id,position").eq("invoice_id", src);
          const next = new Date(); next.setMonth(next.getMonth() + 1);
          await insertRow("recurring_invoices", org.id, { name: `Op basis van ${inv.number}`, customer_id: inv.customer_id, interval: "monthly", next_date: next.toISOString().slice(0, 10), template: { ...Object.fromEntries(["customer_snapshot", "price_mode", "vat_category", "vat_decision", "legal_mention", "doc_discount_type", "doc_discount_value", "shipping", "notes", "terms", "intro_text"].map((k) => [k, inv[k]])), lines } });
          setSrc(""); reload();
        }}>Toevoegen</Button>
      </div>
      <Table>
        <thead><tr><Th>Naam</Th><Th>Klant</Th><Th>Interval</Th><Th>Volgende</Th><Th>Actief</Th><Th></Th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <Td>{r.name}</Td><Td>{customerName(customers.rows.find((c) => c.id === r.customer_id))}</Td>
            <Td><Select value={r.interval} onChange={async (e) => { await updateRow("recurring_invoices", r.id, { interval: e.target.value }); reload(); }}><option value="weekly">Wekelijks</option><option value="monthly">Maandelijks</option><option value="quarterly">Per kwartaal</option><option value="yearly">Jaarlijks</option></Select></Td>
            <Td><Input type="date" value={r.next_date} onChange={async (e) => { await updateRow("recurring_invoices", r.id, { next_date: e.target.value }); reload(); }} /></Td>
            <Td><input type="checkbox" checked={r.active} onChange={async (e) => { await updateRow("recurring_invoices", r.id, { active: e.target.checked }); reload(); }} /></Td>
            <Td><button onClick={async () => { await deleteRow("recurring_invoices", r.id); reload(); }} className="text-muted hover:text-red-500"><Trash2 className="size-4" /></button></Td>
          </tr>
        ))}{!rows.length && <tr><Td colSpan={6} className="text-center text-muted">Geen terugkerende facturen.</Td></tr>}</tbody>
      </Table>
    </Card>
  );
}

function IntegrationsTab() {
  const { org } = useApp();
  const { rows, reload } = useList("integrations", { realtime: false });
  const mollie = rows.find((r) => r.provider === "mollie");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Etsy" actions={<Link href="/etsy"><Button size="sm">Openen</Button></Link>}>
        <p className="text-sm">Officiële Etsy Open API v3 met OAuth 2.0. Bestellingen, producten, voorraad, verzending en kosten. Werkt zodra je Etsy-app is goedgekeurd.</p>
      </Card>
      <Card title="Peppol (e-facturatie)" actions={<Link href="/peppol"><Button size="sm">Openen</Button></Link>}>
        <p className="text-sm">Verzenden en ontvangen van e-facturen via een erkende Peppol Access Point-provider.</p>
      </Card>
      <Card title="Mollie (betaallinks)" actions={mollie?.status === "connected" ? <Badge tone="green">Verbonden</Badge> : <Badge>Niet verbonden</Badge>}>
        <div className="space-y-3 text-sm">
          <p>Met Mollie kan je klanten via een link betalen met Bancontact, kaart, PayPal… De betaling wordt pas als betaald geregistreerd wanneer Mollie ze bevestigt (webhook + controle bij Mollie). Mollie rekent kosten per transactie (zie mollie.com/be/pricing).</p>
          <Field label="Mollie API-sleutel" hint="Begint met live_ of test_. Wordt versleuteld opgeslagen en enkel server-side gebruikt.">
            <div className="flex gap-2"><Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={mollie?.status === "connected" ? "•••••• (opgeslagen)" : "live_…"} />
              <Button loading={busy} onClick={async () => {
                setBusy(true);
                const res = await api("/api/integrations/mollie", { orgId: org!.id, apiKey: key });
                const j = await res.json(); setBusy(false);
                if (!res.ok) return toast.error(j.error);
                toast.ok("Mollie verbonden."); setKey(""); reload();
              }}>Opslaan</Button></div>
          </Field>
        </div>
      </Card>
      <Card title="Stripe">
        <p className="text-sm text-muted">Stripe-betaallinks zijn nog niet gebouwd. Mollie ondersteunt dezelfde betaalmethoden (incl. Bancontact) en is volledig werkend. Je kan Stripe-betalingen intussen handmatig registreren.</p>
      </Card>
      <Card title="Printerkoppelingen">
        <p className="text-sm text-muted">Bambu Lab en Snapmaker bieden geen officiële, openbare API om printers vanuit externe software te beheren. Niet-officiële methodes (bv. LAN-MQTT met toegangscodes) gebruiken we bewust niet. Printuren en status houd je bij via printopdrachten in de planning.</p>
      </Card>
      <Card title="OCR voor bonnetjes">
        <p className="text-sm text-muted">Gratis en lokaal in je browser (Tesseract). Geen externe dienst of kosten. Herkende gegevens moet je altijd bevestigen.</p>
      </Card>
    </div>
  );
}

function UsersTab() {
  const { org } = useApp();
  const { rows } = useList("memberships" as string, { realtime: false, order: [["created_at", true]] });
  return (
    <Card title="Gebruikers en rollen">
      <Table>
        <thead><tr><Th>Gebruiker</Th><Th>Rol</Th><Th>Sinds</Th></tr></thead>
        <tbody>{rows.map((m: any) => <tr key={m.user_id}><Td className="font-mono text-xs">{m.user_id}</Td><Td><Badge>{({ owner: "Eigenaar", admin: "Beheerder", staff: "Medewerker", accountant: "Boekhouder (alleen lezen)" } as any)[m.role]}</Badge></Td><Td>{fdate(m.created_at)}</Td></tr>)}</tbody>
      </Table>
      <div className="mt-4"><Notice>Rollen: <strong>Eigenaar/Beheerder</strong> (alles), <strong>Medewerker</strong> (alles behalve instellingen en integraties), <strong>Boekhouder</strong> (alleen lezen). Extra gebruikers uitnodigen vereist een uitnodigingsfunctie met een server-sleutel; die staat op de lijst voor een volgende versie. Organisatie-ID: <code className="text-xs">{org?.id}</code></Notice></div>
    </Card>
  );
}

function PrivacyTab() {
  const { org } = useApp();
  const audit = useList("audit_log" as string, { realtime: false, order: [["changed_at", false]], limit: 100 });
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-5">
      <Card title="Back-up">
        <div className="space-y-3 text-sm">
          <p>Download een volledige back-up (JSON) van al je gegevens. Bewaar die regelmatig op een veilige plek. In de Firebase-console kun je daarnaast geplande Firestore-back-ups inschakelen (kleine kost per GB).</p>
          <Button icon={<Download className="size-4" />} loading={busy} onClick={async () => {
            setBusy(true);
            const sb = db();
            const tables = ["organizations", "customers", "suppliers", "products", "calculations", "printers", "printer_maintenance", "filament_spools", "inventory_items", "purchases", "quotes", "quote_lines", "invoices", "invoice_lines", "invoice_reminders", "recurring_invoices", "payments", "orders", "order_items", "print_jobs", "expenses", "inbound_documents", "etsy_receipts", "etsy_fees", "audit_log"];
            const out: Record<string, unknown> = { exported_at: new Date().toISOString(), app: "3D Business Studio", version: 1 };
            for (const t of tables) {
              const q = sb.from(t).select("*");
              const { data } = t === "organizations" ? await q.eq("id", org!.id) : await q.eq("org_id", org!.id);
              out[t] = data ?? [];
            }
            downloadBlob(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }), `backup-${org!.name.replace(/\W+/g, "-")}-${new Date().toISOString().slice(0, 10)}.json`);
            setBusy(false);
          }}>Back-up downloaden</Button>
          <p className="text-xs text-muted">Herstellen: neem contact op met je ontwikkelaar of gebruik de Firebase-console (herstel vanuit een geplande Firestore-back-up). Een automatische herstelknop is bewust niet voorzien om te vermijden dat definitieve facturen overschreven worden.</p>
        </div>
      </Card>
      <Card title="AVG / GDPR en bewaartermijnen">
        <div className="space-y-2 text-sm">
          <p className="flex gap-2"><ShieldCheck className="size-4 text-emerald-500" />Gegevens staan in een EU-datacenter (Frankfurt), beschermd met Row Level Security: alleen leden van je bedrijf kunnen ze zien.</p>
          <p>Facturen, creditnota&apos;s en boekhoudstukken moet je in België 10 jaar bewaren. Ze kunnen daarom niet verwijderd worden.</p>
          <p>Vraagt een klant om vergetelheid? Gebruik “Anonimiseren” op de klantfiche: persoonsgegevens worden gewist, maar de wettelijk verplichte factuurgegevens blijven bewaard.</p>
          <p>Gegevensexport per klant: open de klant en kies “Gegevens exporteren”.</p>
        </div>
      </Card>
      <Card title="Auditlog (laatste 100 wijzigingen)" padded={false}>
        <Table className="rounded-none border-0">
          <thead><tr><Th>Tijdstip</Th><Th>Tabel</Th><Th>Actie</Th><Th>Record</Th></tr></thead>
          <tbody>{audit.rows.map((a: any) => <tr key={a.id}><Td className="text-xs">{new Date(a.changed_at).toLocaleString("nl-BE")}</Td><Td>{a.table_name}</Td><Td><Badge tone={a.action === "DELETE" ? "red" : a.action === "INSERT" ? "green" : "blue"}>{a.action}</Badge></Td><Td className="text-xs">{a.new_data?.number ?? a.old_data?.number ?? a.new_data?.name ?? a.record_id?.slice(0, 8)}</Td></tr>)}</tbody>
        </Table>
      </Card>
    </div>
  );
}

export default function Settings() { return <Suspense><SettingsInner /></Suspense>; }
