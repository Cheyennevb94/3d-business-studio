"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { BadgeCheck, Loader2, ShieldQuestion } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { insertRow, nextNumber } from "@/lib/data";
import { COUNTRIES, type Row } from "@/lib/types";
import { Button, Checkbox, Field, Input, Notice, Select, Textarea, Tabs, toast } from "@/components/ui";
import { isValidBelgianEnterpriseNumber, normalizeVatNumber } from "@/lib/core/vat";
import { companyId } from "@/lib/core/company-id";
import { api } from "@/lib/db/client";

export function CountrySelect(p: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={p.value || "BE"} onChange={(e) => p.onChange(e.target.value)}>
      {Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </Select>
  );
}

export async function checkVies(vat: string) {
  const res = await api(`/api/vies?vat=${encodeURIComponent(vat)}`, undefined, "GET");
  return (await res.json()) as { status: "valid" | "invalid" | "unavailable"; name?: string; address?: string; error?: string };
}
export async function checkPeppol(id: string) {
  const res = await api(`/api/peppol/lookup?id=${encodeURIComponent(id)}`, undefined, "GET");
  return (await res.json()) as { found: boolean; name?: string | null; error?: string };
}

/** Klantformulier. Zonder `row` maakt het een nieuwe klant; met `row` + `update` bewerkt het (automatisch opslaan). */
export function CustomerForm({ row, update, onCreated }: { row?: Row; update?: (p: Record<string, any>) => void; onCreated?: (c: Row) => void }) {
  const org = useOrg();
  const [local, setLocal] = useState<Record<string, any>>(row ?? { type: "private", billing_country: "BE", shipping_same: true, language: "nl" });
  const [busy, setBusy] = useState(false);
  const [vies, setVies] = useState<{ status: string; name?: string; address?: string; error?: string } | null>(null);
  const v = row ?? local;
  const set = (patch: Record<string, any>) => (update ? update(patch) : setLocal((x) => ({ ...x, ...patch })));

  async function doVies() {
    const n = normalizeVatNumber(v.vat_number);
    if (!n) return toast.error("Ongeldig btw-nummerformaat (bv. BE0123456789).");
    setBusy(true);
    try {
      const r = await checkVies(n.full);
      setVies(r);
      if (r.status === "valid") {
        const patch: Record<string, any> = { vat_number: n.full, vat_validated: true, vat_checked_at: new Date().toISOString(), vat_check_name: r.name ?? null, vat_check_address: r.address ?? null };
        if (!v.company_name && r.name && r.name !== "---") patch.company_name = r.name;
        if (n.country === "BE" && !v.enterprise_number) patch.enterprise_number = n.number.padStart(10, "0");
        if (n.country === "BE" && r.address && !v.billing_street) {
          const [street, rest] = r.address.split("\n");
          const m = rest?.match(/^(\d{4})\s+(.+)$/);
          patch.billing_street = street?.trim();
          if (m) { patch.billing_postal_code = m[1]; patch.billing_city = m[2].trim(); }
        }
        set(patch);
        toast.ok("Btw-nummer geldig volgens VIES.");
      } else if (r.status === "invalid") {
        set({ vat_validated: false, vat_checked_at: new Date().toISOString() });
        toast.error("Btw-nummer is niet geldig volgens VIES.");
      } else toast.error("VIES is tijdelijk niet beschikbaar. Probeer later opnieuw of vul handmatig in.");
    } finally { setBusy(false); }
  }

  async function doPeppol() {
    const ent = (v.enterprise_number || "").replace(/\D/g, "");
    const id = v.peppol_id || (v.billing_country === "BE" && ent ? `0208:${ent.padStart(10, "0")}` : "");
    if (!id) return toast.error("Vul een ondernemingsnummer of Peppol-ID in.");
    setBusy(true);
    const r = await checkPeppol(id);
    setBusy(false);
    set({ peppol_id: id, peppol_capable: r.found, peppol_checked_at: new Date().toISOString() });
    if (r.error) toast.error(r.error);
    else toast[r.found ? "ok" : "info"](r.found ? `Bereikbaar via Peppol${r.name ? ` (${r.name})` : ""}.` : "Niet gevonden in de Peppol-directory.");
  }

  async function create() {
    if (!v.last_name && !v.company_name && !v.first_name) return toast.error("Vul minstens een naam of bedrijfsnaam in.");
    setBusy(true);
    const num = await nextNumber(org.id, "K");
    const c = await insertRow("customers", org.id, { ...v, customer_number: num });
    setBusy(false);
    if (c) { toast.ok("Klant aangemaakt."); onCreated?.(c); }
  }

  const entInvalid = v.billing_country === "BE" && v.enterprise_number && !isValidBelgianEnterpriseNumber(v.enterprise_number);
  return (
    <div className="space-y-5">
      <Tabs value={v.type} onChange={(t) => set({ type: t })} tabs={[{ value: "private", label: "Particulier" }, { value: "business", label: "Zakelijk" }]} />
      <div className="grid gap-4 sm:grid-cols-2">
        {v.type === "business" && <Field label="Bedrijfsnaam" className="sm:col-span-2"><Input value={v.company_name ?? ""} onChange={(e) => set({ company_name: e.target.value })} /></Field>}
        <Field label="Voornaam"><Input value={v.first_name ?? ""} onChange={(e) => set({ first_name: e.target.value })} /></Field>
        <Field label="Achternaam"><Input value={v.last_name ?? ""} onChange={(e) => set({ last_name: e.target.value })} /></Field>
        <Field label="E-mailadres"><Input type="email" value={v.email ?? ""} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Telefoon"><Input type="tel" value={v.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} /></Field>
      </div>
      {v.type === "business" && (
        <div className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2">
          <Field label={companyId(v.billing_country).label} error={entInvalid ? "Controlegetal klopt niet" : undefined} hint={v.enterprise_number && companyId(v.billing_country).lookup ? <a className="underline" target="_blank" rel="noreferrer" href={companyId(v.billing_country).lookup!(v.enterprise_number)}>Opzoeken in het officiële register</a> : undefined}>
            <Input value={v.enterprise_number ?? ""} onChange={(e) => set({ enterprise_number: e.target.value })} placeholder={companyId(v.billing_country).placeholder} />
          </Field>
          <Field label="Btw-nummer (optioneel)" hint={v.vat_checked_at ? `Gecontroleerd ${new Date(v.vat_checked_at).toLocaleDateString("nl-BE")}` : "Alleen nodig voor 0% btw. Zonder btw-nummer geldt gewoon Belgische btw."}>
            <div className="flex gap-2">
              <Input value={v.vat_number ?? ""} onChange={(e) => set({ vat_number: e.target.value.toUpperCase(), vat_validated: null })} placeholder="BE0123456789" />
              <Button type="button" onClick={doVies} loading={busy} title="Controleer via VIES">VIES</Button>
            </div>
          </Field>
          <div className="flex items-center gap-2 text-sm sm:col-span-2">
            {v.vat_validated === true && <span className="inline-flex items-center gap-1 text-emerald-600"><BadgeCheck className="size-4" /> Geldig btw-nummer (VIES){v.vat_check_name ? `: ${v.vat_check_name}` : ""}</span>}
            {v.vat_validated === false && <span className="inline-flex items-center gap-1 text-red-500"><ShieldQuestion className="size-4" /> Niet geldig volgens VIES</span>}
          </div>
          <Field label="Peppol-ID" hint="Wordt afgeleid uit het ondernemingsnummer (0208:…) voor Belgische bedrijven.">
            <div className="flex gap-2">
              <Input value={v.peppol_id ?? ""} onChange={(e) => set({ peppol_id: e.target.value })} placeholder="0208:0123456789" />
              <Button type="button" onClick={doPeppol} disabled={busy}>{busy ? <Loader2 className="size-4 animate-spin" /> : "Check"}</Button>
            </div>
          </Field>
          <div className="self-end pb-2 text-sm">{v.peppol_capable === true ? <span className="text-emerald-600">Bereikbaar via Peppol</span> : v.peppol_capable === false ? <span className="text-amber-600">Niet gevonden op Peppol</span> : null}</div>
          {vies?.status === "unavailable" && <div className="sm:col-span-2"><Notice tone="warn">{vies.error ?? "VIES is niet bereikbaar."} Je kan verder met handmatige gegevens; de btw-behandeling wordt dan niet automatisch als intracommunautair beschouwd.</Notice></div>}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-6">
        <Field label="Factuuradres" className="sm:col-span-6"><Input value={v.billing_street ?? ""} onChange={(e) => set({ billing_street: e.target.value })} placeholder="Straat en nummer" /></Field>
        <Field label="Postcode" className="sm:col-span-2"><Input value={v.billing_postal_code ?? ""} onChange={(e) => set({ billing_postal_code: e.target.value })} /></Field>
        <Field label="Gemeente" className="sm:col-span-2"><Input value={v.billing_city ?? ""} onChange={(e) => set({ billing_city: e.target.value })} /></Field>
        <Field label="Land" className="sm:col-span-2"><CountrySelect value={v.billing_country} onChange={(c) => set({ billing_country: c, vat_validated: null })} /></Field>
      </div>
      <Checkbox label="Afleveradres is hetzelfde als factuuradres" checked={!!v.shipping_same} onChange={(b) => set({ shipping_same: b })} />
      {!v.shipping_same && (
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="Afleveradres" className="sm:col-span-6"><Input value={v.shipping_street ?? ""} onChange={(e) => set({ shipping_street: e.target.value })} /></Field>
          <Field label="Postcode" className="sm:col-span-2"><Input value={v.shipping_postal_code ?? ""} onChange={(e) => set({ shipping_postal_code: e.target.value })} /></Field>
          <Field label="Gemeente" className="sm:col-span-2"><Input value={v.shipping_city ?? ""} onChange={(e) => set({ shipping_city: e.target.value })} /></Field>
          <Field label="Land" className="sm:col-span-2"><CountrySelect value={v.shipping_country ?? v.billing_country} onChange={(c) => set({ shipping_country: c })} /></Field>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Documenttaal"><Select value={v.language ?? "nl"} onChange={(e) => set({ language: e.target.value })}><option value="nl">Nederlands</option><option value="fr">Frans</option><option value="en">Engels</option></Select></Field>
        <Field label="Klantnummer" hint="Wordt automatisch toegekend."><Input value={v.customer_number ?? ""} disabled /></Field>
      </div>
      <Field label="Notities"><Textarea value={v.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></Field>
      {!row && <div className="flex justify-end"><Button variant="primary" onClick={create} loading={busy}>Klant opslaan</Button></div>}
    </div>
  );
}
