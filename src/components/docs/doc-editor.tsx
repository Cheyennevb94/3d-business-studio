"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Package, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useOrg } from "@/lib/app-context";
import { customerSnapshot, type Row } from "@/lib/types";
import { Button, Card, Checkbox, Field, Input, Select, Textarea, cn, toast } from "@/components/ui";
import { CustomerPicker, ProductPicker } from "./pickers";
import { computeTotals, BE_RATES, type VatDecision } from "@/lib/core/vat";
import { docInput, decide, euDistanceSalesYtd } from "@/lib/documents";
import { formatEUR, D } from "@/lib/core/money";

export function useLines(table: string, fk: string, docId: string | undefined, orgId: string) {
  const sb = supabaseBrowser();
  const [lines, setLines] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<string, Record<string, any>>>({});
  const reload = useCallback(async () => {
    if (!docId) return;
    const { data } = await sb.from(table).select("*").eq(fk, docId).order("position").order("created_at");
    setLines(data ?? []);
    setLoaded(true);
  }, [sb, table, fk, docId]);
  useEffect(() => { reload(); }, [reload]);
  const flushLine = useCallback(async (id: string) => {
    const patch = pending.current[id];
    delete pending.current[id];
    if (!patch) return;
    const { error } = await sb.from(table).update(patch).eq("id", id);
    if (error) toast.error(error.message);
  }, [sb, table]);
  const update = useCallback((id: string, patch: Record<string, any>) => {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    pending.current[id] = { ...(pending.current[id] ?? {}), ...patch };
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => flushLine(id), 600);
  }, [flushLine]);
  const add = useCallback(async (values: Record<string, any>) => {
    const position = lines.length ? Math.max(...lines.map((l) => l.position ?? 0)) + 1 : 0;
    const { data, error } = await sb.from(table).insert({ org_id: orgId, [fk]: docId, position, ...values }).select().single();
    if (error) return toast.error(error.message);
    setLines((ls) => [...ls, data]);
  }, [sb, table, fk, docId, orgId, lines]);
  const remove = useCallback(async (id: string) => {
    const { error } = await sb.from(table).delete().eq("id", id);
    if (error) return toast.error(error.message);
    setLines((ls) => ls.filter((l) => l.id !== id));
  }, [sb, table]);
  useEffect(() => () => { Object.keys(pending.current).forEach((id) => flushLine(id)); }, [flushLine]);
  return { lines, setLines, update, add, remove, loaded, reload };
}

interface Props {
  kind: "quote" | "invoice";
  doc: Row;
  update: (p: Record<string, any>) => void;
  lines: ReturnType<typeof useLines>;
  readOnly: boolean;
}

export function DocEditor({ kind, doc, update, lines: L, readOnly }: Props) {
  const org = useOrg();
  const [pickProduct, setPickProduct] = useState(false);
  const [ossYtd, setOssYtd] = useState(0);
  useEffect(() => { euDistanceSalesYtd(org.id).then(setOssYtd); }, [org.id]);

  const ctxExtras = doc.vat_decision?.ctx ?? {};
  const decision: VatDecision | null = useMemo(
    () => (doc.customer_snapshot ? decide(org, doc.customer_snapshot, ctxExtras, ossYtd) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [org, doc.customer_snapshot, JSON.stringify(ctxExtras), ossYtd],
  );

  const autoVat = org.automations?.auto_vat !== false;
  const stored = doc.vat_decision ?? {};
  const decisionDiffers = !!decision && (stored.scenario !== decision.scenario || stored.category !== decision.category || stored.legalMention !== decision.legalMention || stored.needsConfirmation !== decision.needsConfirmation);
  const applyDecision = () => {
    if (!decision) return;
    update({
      vat_category: decision.category,
      legal_mention: decision.legalMention,
      vat_decision: { ...decision, ctx: ctxExtras },
      ...(kind === "invoice" ? { vat_confirmed: autoVat ? !decision.needsConfirmation : false } : {}),
    });
  };
  // btw-beslissing bewaren wanneer ze verandert (alleen in bewerkbare documenten en als de automatisering aan staat)
  useEffect(() => {
    if (readOnly || !decision || !autoVat) return;
    if (stored.scenario !== decision.scenario || stored.category !== decision.category || stored.legalMention !== decision.legalMention || stored.needsConfirmation !== decision.needsConfirmation) {
      update({
        vat_category: decision.category,
        legal_mention: decision.legalMention,
        vat_decision: { ...decision, ctx: ctxExtras },
        ...(kind === "invoice" ? { vat_confirmed: !decision.needsConfirmation } : {}),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision, readOnly]);

  const totals = useMemo(() => computeTotals(docInput(doc, L.lines)), [doc, L.lines]);

  // totalen automatisch bijwerken
  useEffect(() => {
    if (readOnly || !L.loaded) return;
    const patch: Record<string, any> = {
      total_excl: totals.taxExclusive.toFixed(2),
      total_vat: totals.vatTotal.toFixed(2),
      total_incl: totals.taxInclusive.plus(totals.rounding).toFixed(2),
    };
    if (kind === "invoice") {
      patch.payable = totals.payable.toFixed(2);
      patch.rounding = totals.rounding.toFixed(2);
      patch.vat_breakdown = totals.breakdown.map((b) => ({ rate: b.rate.toFixed(2), category: b.category, taxable: b.taxable.toFixed(2), vat: b.vat.toFixed(2) }));
    }
    const changed = Object.entries(patch).some(([k, v]) => JSON.stringify(doc[k] != null && typeof v === "string" ? Number(doc[k]).toFixed(2) : doc[k]) !== JSON.stringify(v));
    if (changed) update(patch);
    if (kind === "invoice") totals.lines.forEach((t, i) => { const l = L.lines[i]; if (l && Number(l.net ?? 0).toFixed(2) !== t.net.toFixed(2)) L.update(l.id, { net: t.net.toFixed(2) }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totals, readOnly, L.loaded]);

  const destRate = decision && decision.rateCountry !== "BE" ? decision.defaultRate : null;
  const rates = destRate != null ? [destRate, 0] : [...BE_RATES];
  const zero = ["E", "AE", "K", "G", "O"].includes(doc.vat_category);

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <Card title="Klant & gegevens">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Klant" className="sm:col-span-2">
              <CustomerPicker value={doc.customer_id} disabled={readOnly} onSelect={(c) => update({ customer_id: c.id, customer_snapshot: customerSnapshot(c) })} />
            </Field>
            <Field label={kind === "quote" ? "Offertedatum" : "Factuurdatum"}><Input type="date" disabled={readOnly} value={doc.issue_date ?? ""} onChange={(e) => update({ issue_date: e.target.value })} /></Field>
            {kind === "quote" ? (
              <Field label="Geldig tot"><Input type="date" disabled={readOnly} value={doc.valid_until ?? ""} onChange={(e) => update({ valid_until: e.target.value })} /></Field>
            ) : (
              <Field label="Vervaldatum"><Input type="date" disabled={readOnly} value={doc.due_date ?? ""} onChange={(e) => update({ due_date: e.target.value })} /></Field>
            )}
            {kind === "invoice" && <Field label="Leveringsdatum" hint="Indien verschillend van de factuurdatum."><Input type="date" disabled={readOnly} value={doc.delivery_date ?? ""} onChange={(e) => update({ delivery_date: e.target.value || null })} /></Field>}
            <Field label="Prijzen ingegeven">
              <Select disabled={readOnly} value={doc.price_mode} onChange={(e) => update({ price_mode: e.target.value })}>
                <option value="excl">Exclusief btw</option><option value="incl">Inclusief btw</option>
              </Select>
            </Field>
          </div>
        </Card>

        {decision && (
          <Card title="Btw-behandeling">
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                {decision.needsConfirmation ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />}
                <div>
                  {decision.reasons.map((r, i) => <p key={i}>{r}</p>)}
                  {decision.legalMention && <p className="mt-1 font-medium">Vermelding: “{decision.legalMention}”</p>}
                </div>
              </div>
              {decision.warnings.map((w, i) => <p key={i} className="flex gap-2 text-amber-700 dark:text-amber-300"><Info className="mt-0.5 size-4 shrink-0" />{w}</p>)}
              <div className="flex flex-wrap gap-4 border-t border-line pt-3">
                <Select className="w-auto" disabled={readOnly} value={ctxExtras.supplyKind ?? "goods"} onChange={(e) => update({ vat_decision: { ...(doc.vat_decision ?? {}), ctx: { ...ctxExtras, supplyKind: e.target.value }, scenario: null } })}>
                  <option value="goods">Levering van goederen (3D-prints)</option><option value="services">Dienst (ontwerp, advies…)</option>
                </Select>
                {doc.customer_snapshot?.country && !["BE"].includes(doc.customer_snapshot.country) && !decision.reasons.join().includes("EU-") && (
                  <Checkbox label="Goederen verlaten de EU (uitvoerbewijs aanwezig)" checked={!!ctxExtras.goodsLeaveEU} onChange={(b) => !readOnly && update({ vat_decision: { ...(doc.vat_decision ?? {}), ctx: { ...ctxExtras, goodsLeaveEU: b }, scenario: null } })} />
                )}
              </div>
              {!autoVat && !readOnly && decisionDiffers && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-brand/10 p-3"><span>Automatische btw staat uit. Dit is het voorstel; pas het toe als het klopt.</span><Button size="sm" variant="primary" onClick={applyDecision}>Btw-voorstel toepassen</Button></div>
              )}
              {!autoVat && kind === "invoice" && !decision.needsConfirmation && !readOnly && (
                <Checkbox label="Btw-behandeling bevestigd" checked={!!doc.vat_confirmed} onChange={(b) => update({ vat_confirmed: b })} />
              )}
              {destRate != null && !readOnly && (
                <Button size="sm" onClick={() => L.lines.forEach((l) => L.update(l.id, { vat_rate: destRate }))}>Pas {destRate}% ({decision.rateCountry}) toe op alle lijnen</Button>
              )}
              {kind === "invoice" && decision.needsConfirmation && (
                <div className="rounded-lg bg-amber-500/10 p-3">
                  <Checkbox label="Ik heb de voorwaarden gecontroleerd en bevestig deze btw-behandeling" checked={!!doc.vat_confirmed} onChange={(b) => !readOnly && update({ vat_confirmed: b })} />
                </div>
              )}
            </div>
          </Card>
        )}

        <Card title="Producten en diensten" padded={false} actions={!readOnly && (
          <>
            <Button size="sm" icon={<Package className="size-4" />} onClick={() => setPickProduct(true)}>Product</Button>
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => L.add({ name: "", quantity: 1, unit_price: 0, vat_rate: zero ? 0 : destRate ?? org.default_vat_rate })}>Lijn</Button>
          </>
        )}>
          <div className="divide-y divide-line">
            {L.lines.map((l, i) => (
              <div key={l.id} className="grid grid-cols-12 gap-2 p-3">
                <div className="col-span-12 space-y-1.5 md:col-span-5">
                  <Input disabled={readOnly} placeholder="Omschrijving" value={l.name ?? ""} onChange={(e) => L.update(l.id, { name: e.target.value })} className="font-medium" />
                  <Input disabled={readOnly} placeholder="Details (kleur, personalisatie…)" value={l.description ?? ""} onChange={(e) => L.update(l.id, { description: e.target.value })} className="h-8 text-xs" />
                </div>
                <Field label={<span className="text-xs text-muted">Aantal</span>} className="col-span-3 md:col-span-1">
                  <Input disabled={readOnly} type="number" step="any" value={l.quantity ?? ""} onChange={(e) => L.update(l.id, { quantity: e.target.value })} />
                </Field>
                <Field label={<span className="text-xs text-muted">Prijs/st {doc.price_mode === "incl" ? "incl." : "excl."}</span>} className="col-span-5 md:col-span-2">
                  <Input disabled={readOnly} type="number" step="0.01" value={l.unit_price ?? ""} onChange={(e) => L.update(l.id, { unit_price: e.target.value })} />
                </Field>
                <Field label={<span className="text-xs text-muted">Korting</span>} className="col-span-4 md:col-span-2">
                  <div className="flex">
                    <Input disabled={readOnly} type="number" step="any" value={l.discount_value ?? ""} onChange={(e) => L.update(l.id, { discount_value: e.target.value || null, discount_type: l.discount_type ?? "pct" })} className="rounded-r-none" />
                    <Select disabled={readOnly} value={l.discount_type ?? "pct"} onChange={(e) => L.update(l.id, { discount_type: e.target.value })} className="w-14 rounded-l-none border-l-0 px-1"><option value="pct">%</option><option value="amount">€</option></Select>
                  </div>
                </Field>
                <Field label={<span className="text-xs text-muted">Btw</span>} className="col-span-4 md:col-span-1">
                  <Select disabled={readOnly || zero} value={zero ? "0" : String(Number(l.vat_rate))} onChange={(e) => L.update(l.id, { vat_rate: e.target.value })} className="px-1">
                    {[...new Set([...rates, Number(l.vat_rate)])].map((r) => <option key={r} value={String(r)}>{r}%</option>)}
                  </Select>
                </Field>
                <div className="col-span-8 flex items-end justify-end gap-2 md:col-span-1">
                  <div className="num pb-2 text-right text-sm font-semibold">{formatEUR(totals.lines[i]?.lineTotalInModeAfterDiscount)}</div>
                  {!readOnly && <button onClick={() => L.remove(l.id)} className="mb-1.5 rounded p-1.5 text-muted hover:bg-red-500/10 hover:text-red-500" aria-label="Verwijderen"><Trash2 className="size-4" /></button>}
                </div>
              </div>
            ))}
            {!L.lines.length && <div className="p-8 text-center text-sm text-muted">Nog geen lijnen. Voeg een product of vrije lijn toe.</div>}
          </div>
        </Card>

        <Card title="Teksten">
          <div className="grid gap-4">
            <Field label="Inleiding"><Textarea disabled={readOnly} value={doc.intro_text ?? ""} onChange={(e) => update({ intro_text: e.target.value })} placeholder={kind === "quote" ? org.quote_text ?? "" : org.invoice_text ?? ""} /></Field>
            <Field label="Opmerkingen"><Textarea disabled={readOnly} value={doc.notes ?? ""} onChange={(e) => update({ notes: e.target.value })} /></Field>
            <Field label="Voorwaarden" hint="Leeg = je algemene voorwaarden uit Instellingen."><Textarea disabled={readOnly} value={doc.terms ?? ""} onChange={(e) => update({ terms: e.target.value })} /></Field>
          </div>
        </Card>
      </div>

      <div className="space-y-5 xl:sticky xl:top-6 xl:self-start">
        <Card title="Totaal">
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <Field label={<span className="text-xs text-muted">Korting op totaal</span>}>
                <div className="flex">
                  <Input disabled={readOnly} type="number" step="any" value={doc.doc_discount_value ?? ""} onChange={(e) => update({ doc_discount_value: e.target.value || null, doc_discount_type: doc.doc_discount_type ?? "pct" })} className="rounded-r-none" />
                  <Select disabled={readOnly} value={doc.doc_discount_type ?? "pct"} onChange={(e) => update({ doc_discount_type: e.target.value })} className="w-14 rounded-l-none border-l-0 px-1"><option value="pct">%</option><option value="amount">€</option></Select>
                </div>
              </Field>
              <Field label={<span className="text-xs text-muted">Verzendkosten</span>}>
                <Input disabled={readOnly} type="number" step="0.01" value={doc.shipping ?? ""} onChange={(e) => update({ shipping: e.target.value || 0 })} />
              </Field>
              {kind === "quote" && (
                <Field label={<span className="text-xs text-muted">Voorschot %</span>} className="col-span-2">
                  <Input disabled={readOnly} type="number" step="any" value={doc.deposit_pct ?? ""} onChange={(e) => update({ deposit_pct: e.target.value || 0 })} />
                </Field>
              )}
            </div>
            <p className="text-xs text-muted">Verzendkosten volgen het btw-tarief van de goederen (proportioneel bij gemengde tarieven).</p>
            <div className="space-y-1.5 border-t border-line pt-3">
              <Row k="Subtotaal lijnen" v={formatEUR(totals.linesNetTotal)} />
              {!totals.docDiscount.isZero() && <Row k="Korting" v={`− ${formatEUR(totals.docDiscount)}`} />}
              {!totals.shippingNet.isZero() && <Row k="Verzending" v={formatEUR(totals.shippingNet)} />}
              <Row k="Totaal excl. btw" v={formatEUR(totals.taxExclusive)} strong />
              {totals.breakdown.map((b) => <Row key={b.rate.toString()} k={`Btw ${b.rate.toString()}% op ${formatEUR(b.taxable)}`} v={formatEUR(b.vat)} muted />)}
              {!totals.rounding.isZero() && <Row k="Afronding" v={formatEUR(totals.rounding)} muted />}
              <Row k="Totaal incl. btw" v={formatEUR(totals.taxInclusive.plus(totals.rounding))} strong big />
              {!totals.prepaid.isZero() && <Row k="Reeds betaald voorschot" v={`− ${formatEUR(totals.prepaid)}`} />}
              {kind === "invoice" && <Row k="Te betalen" v={formatEUR(totals.payable)} strong />}
              {kind === "quote" && D(doc.deposit_pct).gt(0) && <Row k={`Voorschot ${doc.deposit_pct}%`} v={formatEUR(totals.taxInclusive.mul(D(doc.deposit_pct)).div(100))} />}
            </div>
          </div>
        </Card>
      </div>
      <ProductPicker open={pickProduct} onClose={() => setPickProduct(false)} onPick={(p) => {
        const priceExcl = D(p.sale_price);
        const unit = doc.price_mode === "incl" ? priceExcl.mul(D(1).plus(D(zero ? 0 : p.vat_rate).div(100))).toDecimalPlaces(2) : priceExcl;
        L.add({ product_id: p.id, name: p.name, description: p.description?.slice(0, 200) ?? null, quantity: 1, unit_price: unit.toFixed(4), vat_rate: zero ? 0 : destRate ?? p.vat_rate, image_path: p.images?.[0] ?? null });
      }} />
    </div>
  );
}

function Row({ k, v, strong, big, muted }: { k: string; v: string; strong?: boolean; big?: boolean; muted?: boolean }) {
  return <div className={cn("flex justify-between gap-3", muted && "text-muted", strong && "font-semibold", big && "text-base")}><span>{k}</span><span className="num">{v}</span></div>;
}
