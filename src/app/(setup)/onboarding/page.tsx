"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ArrowRight, ArrowLeft, Check } from "lucide-react";
import { useApp } from "@/lib/app-context";
import { useOrgEditor } from "@/lib/use-org-editor";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Card, Field, Input, Notice, SaveIndicator, cn, toast } from "@/components/ui";
import { BrandSection, CalcDefaultsSection, CompanySection, PaymentSection, VatSection } from "@/components/settings-sections";
import { useList, updateRow } from "@/lib/data";

const STEPS = ["Bedrijf", "Btw-regeling", "Printers", "Betaalgegevens", "Huisstijl", "Calculator"];

export default function Onboarding() {
  const { org: ctxOrg, loading, user } = useApp();
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const { org, update, state, flush } = useOrgEditor();

  if (loading) return <div className="grid min-h-dvh place-items-center"><Loader2 className="size-6 animate-spin" /></div>;
  if (!user) { router.replace("/login"); return null; }

  if (!ctxOrg) {
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <Card className="w-full max-w-md">
          <h1 className="text-xl font-semibold">Welkom bij 3D Business Studio</h1>
          <p className="mt-1 text-sm text-muted">Hoe heet je bedrijf? Daarna overlopen we samen de instellingen (± 5 minuten).</p>
          <div className="mt-5 space-y-4">
            <Field label="Bedrijfsnaam"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button variant="primary" className="w-full" loading={busy} disabled={!name.trim()} onClick={async () => {
              setBusy(true);
              const { error } = await supabaseBrowser().rpc("create_organization", { p_name: name.trim(), p_demo: false });
              if (error) { toast.error(error.message); setBusy(false); return; }
              window.location.reload();
            }}>Starten</Button>
          </div>
        </Card>
      </main>
    );
  }
  if (!org) return null;

  async function finish() {
    await flush();
    if (!org!.street || !org!.city || !org!.name) { setStep(0); return toast.error("Vul minstens naam en adres in."); }
    await updateRow("organizations", org!.id, { onboarding_completed: true });
    window.location.href = "/";
  }

  return (
    <main className="mx-auto max-w-3xl p-4 py-8 sm:p-8">
      <div className="mb-6 flex items-center justify-between">
        <div><h1 className="text-2xl font-semibold tracking-tight">Eerste installatie</h1><p className="text-sm text-muted">Alles wordt automatisch opgeslagen en later in Instellingen aanpasbaar.</p></div>
        <SaveIndicator state={state} />
      </div>
      <ol className="mb-6 flex gap-1 overflow-x-auto">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button onClick={() => setStep(i)} className={cn("w-full whitespace-nowrap border-b-2 px-2 pb-2 text-left text-xs font-medium", i === step ? "border-brand text-brand" : i < step ? "border-emerald-500 text-fg" : "border-line text-muted")}>
              {i < step && <Check className="mr-1 inline size-3" />}{i + 1}. {s}
            </button>
          </li>
        ))}
      </ol>
      <Card>
        {step === 0 && <CompanySection org={org} update={update} />}
        {step === 1 && <VatSection org={org} update={update} />}
        {step === 2 && <PrintersStep />}
        {step === 3 && <PaymentSection org={org} update={update} />}
        {step === 4 && <BrandSection org={org} update={update} />}
        {step === 5 && <><CalcDefaultsSection org={org} update={update} /><div className="mt-4"><Notice>Deze waarden gebruikt de prijscalculator als vertrekpunt. Je kan ze per berekening aanpassen.</Notice></div></>}
      </Card>
      <div className="mt-5 flex justify-between">
        <Button disabled={step === 0} icon={<ArrowLeft className="size-4" />} onClick={() => setStep(step - 1)}>Vorige</Button>
        {step < STEPS.length - 1
          ? <Button variant="primary" onClick={() => setStep(step + 1)}>Volgende <ArrowRight className="size-4" /></Button>
          : <Button variant="primary" icon={<Check className="size-4" />} onClick={finish}>Klaar, naar het dashboard</Button>}
      </div>
    </main>
  );
}

function PrintersStep() {
  const { rows, setRows } = useList("printers", { order: [["sort", true]] });
  const set = (id: string, patch: Record<string, unknown>) => { setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r))); updateRow("printers", id, patch); };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Je printers zijn al toegevoegd. Vul aankoopprijs en gemiddeld verbruik in: dat bepaalt de machinekost per printuur. Exacte cijfers vind je op de typeplaat of met een verbruiksmeter. Laat leeg wat je niet weet.</p>
      {rows.map((p) => (
        <div key={p.id} className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-4">
          <Field label="Naam" className="sm:col-span-4"><Input value={p.name} onChange={(e) => set(p.id, { name: e.target.value })} /></Field>
          <Field label="Aankoopprijs (€)"><Input type="number" step="0.01" value={p.purchase_price ?? ""} onChange={(e) => set(p.id, { purchase_price: e.target.value || 0 })} /></Field>
          <Field label="Gem. verbruik (W)"><Input type="number" value={p.power_w ?? ""} onChange={(e) => set(p.id, { power_w: e.target.value || 0 })} /></Field>
          <Field label="Levensduur (uren)"><Input type="number" value={p.lifetime_hours ?? ""} onChange={(e) => set(p.id, { lifetime_hours: e.target.value || 0 })} /></Field>
          <Field label="Aankoopdatum"><Input type="date" value={p.purchase_date ?? ""} onChange={(e) => set(p.id, { purchase_date: e.target.value || null })} /></Field>
        </div>
      ))}
    </div>
  );
}
