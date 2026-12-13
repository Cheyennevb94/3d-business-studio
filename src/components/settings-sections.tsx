"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Upload } from "lucide-react";
import type { Org } from "@/lib/types";
import { Button, Checkbox, Field, Input, Notice, Select, Textarea, toast } from "@/components/ui";
import { CountrySelect, checkVies } from "@/components/customer-form";
import { isValidBelgianEnterpriseNumber, normalizeVatNumber, EU_STANDARD_RATES } from "@/lib/core/vat";
import { companyId } from "@/lib/core/company-id";
import { isValidIBAN } from "@/lib/core/payment-codes";
import { useSignedUrl, logoToDataUrl } from "@/lib/data";

type Up = (p: Partial<Org>) => void;

export function CompanySection({ org, update }: { org: Org; update: Up }) {
  const [busy, setBusy] = useState(false);
  const entBad = org.country === "BE" && org.enterprise_number && !isValidBelgianEnterpriseNumber(org.enterprise_number);
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <Field label="Bedrijfsnaam *" className="sm:col-span-3"><Input value={org.name ?? ""} onChange={(e) => update({ name: e.target.value })} /></Field>
      <Field label="Naam eigenaar" className="sm:col-span-3"><Input value={org.owner_name ?? ""} onChange={(e) => update({ owner_name: e.target.value })} /></Field>
      <Field label="Adres (straat en nummer) *" className="sm:col-span-6"><Input value={org.street ?? ""} onChange={(e) => update({ street: e.target.value })} /></Field>
      <Field label="Postcode *" className="sm:col-span-2"><Input value={org.postal_code ?? ""} onChange={(e) => update({ postal_code: e.target.value })} /></Field>
      <Field label="Vestigingsplaats *" className="sm:col-span-2"><Input value={org.city ?? ""} onChange={(e) => update({ city: e.target.value })} /></Field>
      <Field label="Land" className="sm:col-span-2"><CountrySelect value={org.country} onChange={(c) => update({ country: c })} /></Field>
      <Field label={companyId(org.country).label} className="sm:col-span-3" error={entBad ? "Controlegetal klopt niet" : undefined}><Input value={org.enterprise_number ?? ""} placeholder={companyId(org.country).placeholder} onChange={(e) => update({ enterprise_number: e.target.value })} /></Field>
      <Field label="Btw-nummer" className="sm:col-span-3" hint="Ook nodig bij de vrijstellingsregeling (je hebt een btw-nummer).">
        <div className="flex gap-2">
          <Input value={org.vat_number ?? ""} placeholder="BE0123456789" onChange={(e) => update({ vat_number: e.target.value.toUpperCase() })} />
          <Button type="button" loading={busy} onClick={async () => {
            const n = normalizeVatNumber(org.vat_number);
            if (!n) return toast.error("Ongeldig btw-nummer.");
            setBusy(true);
            const r = await checkVies(n.full);
            setBusy(false);
            if (r.status === "valid") { toast.ok(`Geldig: ${r.name ?? ""}`); update({ vat_number: n.full, ...(n.country === "BE" && !org.enterprise_number ? { enterprise_number: n.number } : {}) }); }
            else toast.error(r.status === "invalid" ? "Niet geldig volgens VIES." : (r.error ?? "VIES niet bereikbaar."));
          }}>VIES</Button>
        </div>
      </Field>
      <Field label="Telefoon" className="sm:col-span-2"><Input value={org.phone ?? ""} onChange={(e) => update({ phone: e.target.value })} /></Field>
      <Field label="E-mailadres" className="sm:col-span-2"><Input type="email" value={org.email ?? ""} onChange={(e) => update({ email: e.target.value })} /></Field>
      <Field label="Website" className="sm:col-span-2"><Input value={org.website ?? ""} onChange={(e) => update({ website: e.target.value })} /></Field>
    </div>
  );
}

export function VatSection({ org, update }: { org: Org; update: Up }) {
  return (
    <div className="space-y-4">
      <Field label="Btw-regeling">
        <Select value={org.vat_regime} onChange={(e) => update({ vat_regime: e.target.value as Org["vat_regime"] })}>
          <option value="normal">Normale btw-regeling (btw aanrekenen)</option>
          <option value="franchise">Bijzondere vrijstellingsregeling kleine ondernemingen (omzet ≤ € 25.000)</option>
          <option value="exempt_art44">Vrijgesteld (art. 44)</option>
        </Select>
      </Field>
      {!org.vat_number && org.vat_regime === "normal" && <Notice tone="info">Nog geen btw-nummer? Je kunt gewoon facturen maken. Val je onder de vrijstellingsregeling voor kleine ondernemingen, kies die dan hierboven: dan komt er geen btw op je facturen en wordt de verplichte vermelding automatisch toegevoegd.</Notice>}
      {org.vat_regime === "franchise" && <Notice tone="warn">Onder de vrijstellingsregeling reken je geen btw aan en mag je geen btw aftrekken. Op elke factuur verschijnt automatisch “Bijzondere vrijstellingsregeling kleine ondernemingen”. Ook jij valt sinds 1/1/2026 onder de verplichting om B2B-facturen elektronisch (Peppol) te versturen en te ontvangen.</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Standaard btw-tarief"><Select value={String(org.default_vat_rate)} onChange={(e) => update({ default_vat_rate: Number(e.target.value) })}><option value="21">21%</option><option value="12">12%</option><option value="6">6%</option><option value="0">0%</option></Select></Field>
        <Field label="Prijzen standaard ingeven"><Select value={org.default_price_mode} onChange={(e) => update({ default_price_mode: e.target.value as "excl" | "incl" })}><option value="excl">Exclusief btw (B2B)</option><option value="incl">Inclusief btw (B2C)</option></Select></Field>
      </div>
      <Checkbox label="Geregistreerd voor de OSS-regeling (Unieregeling)" hint="Nodig zodra je B2C-afstandsverkopen naar andere EU-landen samen meer dan € 10.000 per jaar bedragen. De app waarschuwt je bij 80% van de drempel." checked={org.oss_registered} onChange={(b) => update({ oss_registered: b })} />
      <details className="rounded-lg border border-line p-3 text-sm">
        <summary className="cursor-pointer font-medium">Btw-tarieven andere EU-landen (OSS) controleren of aanpassen</summary>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {Object.entries(EU_STANDARD_RATES).filter(([c]) => c !== "BE").map(([c, r]) => (
            <Field key={c} label={<span className="text-xs">{c}</span>}><Input type="number" step="0.1" value={org.vat_rate_overrides?.[c] ?? r} onChange={(e) => update({ vat_rate_overrides: { ...org.vat_rate_overrides, [c]: Number(e.target.value) } })} /></Field>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Standaardtarieven (stand december 2026). Controleer ze op de EU-databank TEDB voor je ze gebruikt.</p>
      </details>
    </div>
  );
}

export function PaymentSection({ org, update }: { org: Org; update: Up }) {
  const ibanBad = !!org.iban && !isValidIBAN(org.iban);
  const pm = org.payment_methods ?? {};
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="IBAN *" error={ibanBad ? "Ongeldig IBAN" : undefined} className="sm:col-span-2"><Input value={org.iban ?? ""} onChange={(e) => update({ iban: e.target.value.toUpperCase() })} placeholder="BE00 0000 0000 0000" /></Field>
        <Field label="BIC"><Input value={org.bic ?? ""} onChange={(e) => update({ bic: e.target.value.toUpperCase() })} /></Field>
        <Field label="Standaard betalingstermijn (dagen)" hint="Wettelijk max. 60 dagen tussen ondernemingen."><Input type="number" min={0} max={365} value={org.payment_terms_days ?? 30} onChange={(e) => update({ payment_terms_days: Number(e.target.value) })} /></Field>
      </div>
      <div>
        <div className="mb-2 text-sm font-medium">Betaalmethoden die je aanbiedt</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {[["bank", "Bankoverschrijving (met EPC-QR-code)"], ["cash", "Contant"], ["bancontact", "Bancontact (terminal of via Mollie)"], ["paypal", "PayPal"], ["mollie", "Mollie-betaallinks (Bancontact, kaart, …)"], ["stripe", "Stripe"], ["etsy", "Etsy Payments"]].map(([k, l]) => (
            <Checkbox key={k} label={l} checked={!!pm[k]} onChange={(b) => update({ payment_methods: { ...pm, [k]: b } })} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function BrandSection({ org, update }: { org: Org; update: Up }) {
  const logo = useSignedUrl(org.logo_path);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <div className="grid size-24 place-items-center overflow-hidden rounded-xl border border-line bg-white" style={{ backgroundImage: "linear-gradient(45deg,#e5e7eb 25%,transparent 25%,transparent 75%,#e5e7eb 75%),linear-gradient(45deg,#e5e7eb 25%,transparent 25%,transparent 75%,#e5e7eb 75%)", backgroundSize: "12px 12px", backgroundPosition: "0 0,6px 6px" }}>{logo ? <img src={logo} alt="Logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">Geen logo</span>}</div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-4 py-2 text-sm font-medium hover:bg-panel2">
          <Upload className="size-4" />Logo uploaden
          <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            e.target.value = "";
            if (f.size > 10_000_000) return toast.error("Maximaal 10 MB.");
            try { update({ logo_path: await logoToDataUrl(f) }); toast.ok("Logo opgeslagen."); }
            catch (err) { toast.error((err as Error).message); }
          }} />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Hoofdkleur"><div className="flex gap-2"><input type="color" value={org.brand_primary} onChange={(e) => update({ brand_primary: e.target.value })} className="h-10 w-14 rounded border border-line" /><Input value={org.brand_primary} onChange={(e) => update({ brand_primary: e.target.value })} /></div></Field>
        <Field label="Accentkleur"><div className="flex gap-2"><input type="color" value={org.brand_accent} onChange={(e) => update({ brand_accent: e.target.value })} className="h-10 w-14 rounded border border-line" /><Input value={org.brand_accent} onChange={(e) => update({ brand_accent: e.target.value })} /></div></Field>
        <Field label="Factuursjabloon"><Select value={org.invoice_template} onChange={(e) => update({ invoice_template: e.target.value })}><option value="modern">Modern</option><option value="classic">Klassiek</option><option value="minimal">Minimalistisch</option></Select></Field>
      </div>
    </div>
  );
}

export function TextsSection({ org, update }: { org: Org; update: Up }) {
  return (
    <div className="space-y-4">
      <Field label="Standaardtekst op offertes"><Textarea value={org.quote_text ?? ""} onChange={(e) => update({ quote_text: e.target.value })} placeholder="Bedankt voor je aanvraag! Hieronder vind je onze offerte…" /></Field>
      <Field label="Standaardtekst op facturen"><Textarea value={org.invoice_text ?? ""} onChange={(e) => update({ invoice_text: e.target.value })} placeholder="Bedankt voor je bestelling!" /></Field>
      <Field label="Algemene voorwaarden" hint="Worden onderaan offertes en facturen afgedrukt. Laat ze bij voorkeur nakijken door een jurist."><Textarea className="min-h-40" value={org.terms_conditions ?? ""} onChange={(e) => update({ terms_conditions: e.target.value })} /></Field>
    </div>
  );
}

export function CalcDefaultsSection({ org, update }: { org: Org; update: Up }) {
  const c = org.calc_defaults ?? {};
  const set = (k: string, v: any) => update({ calc_defaults: { ...c, [k]: v } });
  const F = (k: string, label: string, hint?: string, step = "0.01") => <Field label={label} hint={hint}><Input type="number" step={step} value={c[k] ?? ""} onChange={(e) => set(k, e.target.value === "" ? null : Number(e.target.value))} /></Field>;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {F("kwh_price", "Elektriciteitsprijs per kWh (€)", "Zie je energiefactuur (all-in prijs).", "0.001")}
      {F("hourly_rate", "Uurtarief arbeid (€)")}
      {F("failure_rate_pct", "Mislukte prints (%)", "Gemiddeld materiaal- en machineverlies.", "0.1")}
      {F("target_margin_pct", "Gewenste winstmarge (%)", undefined, "0.1")}
      {F("packaging", "Standaard verpakking per product (€)")}
      {F("platform_fee_pct", "Etsy-transactiekost (%)", "Standaard 6,5% op prijs + verzending.", "0.1")}
      {F("payment_fee_pct", "Betaalkost (%)", "Controleer het tarief voor België in je Etsy- of Mollie-account.", "0.1")}
      {F("payment_fee_fixed", "Vaste betaalkost per bestelling (€)")}
      {F("listing_fee", "Listingkost per verkoop (€)", "Etsy: $0,20 per listing, omgerekend.")}
    </div>
  );
}
