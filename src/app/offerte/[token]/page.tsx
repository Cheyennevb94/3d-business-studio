"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { use, useEffect, useState } from "react";
import { Loader2, CheckCircle2, XCircle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { computeTotals } from "@/lib/core/vat";
import { formatEUR } from "@/lib/core/money";
import { Button, Field, Input, Notice, Textarea } from "@/components/ui";

export default function PublicQuote({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const sb = supabaseBrowser();
  const [q, setQ] = useState<any>(undefined);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = () => sb.rpc("get_public_quote", { p_token: token }).then(({ data }) => setQ(data ?? null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [token]);
  if (q === undefined) return <div className="grid min-h-dvh place-items-center"><Loader2 className="size-6 animate-spin" /></div>;
  if (!q) return <div className="grid min-h-dvh place-items-center p-6 text-center">Deze offerte bestaat niet of is niet meer beschikbaar.</div>;
  const zero = ["E", "AE", "K", "G", "O"].includes(q.vat_category);
  const t = computeTotals({ priceMode: q.price_mode, category: q.vat_category, forceZero: zero, lines: q.lines.map((l: any) => ({ quantity: l.quantity, unitPrice: l.unit_price, vatRate: l.vat_rate, discountType: l.discount_type, discountValue: l.discount_value })), docDiscountType: q.doc_discount_type, docDiscountValue: q.doc_discount_value, shipping: q.shipping, shippingVatRate: q.shipping_vat_rate === "follow" || !q.shipping_vat_rate ? "follow" : q.shipping_vat_rate });
  async function respond(accept: boolean) {
    setBusy(true); setErr(null);
    const { error } = await sb.rpc("respond_public_quote", { p_token: token, p_accept: accept, p_name: name, p_reason: reason || null });
    setBusy(false);
    if (error) setErr(error.message); else load();
  }
  const s = q.seller;
  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8" style={{ ["--brand" as any]: s.brand_primary }}>
      <div className="rounded-2xl border border-line bg-panel p-6 shadow-sm sm:p-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row">
          <div><div className="text-lg font-semibold">{s.name}</div><div className="text-sm text-muted">{[s.street, `${s.postal_code ?? ""} ${s.city ?? ""}`, s.vat_number].filter(Boolean).join(" · ")}</div></div>
          <div className="sm:text-right"><div className="text-2xl font-semibold text-brand">Offerte</div><div className="text-sm">{q.number}</div><div className="text-xs text-muted">Geldig tot {q.valid_until ? new Date(q.valid_until).toLocaleDateString("nl-BE") : "—"}</div></div>
        </div>
        <div className="mt-6 text-sm"><div className="text-xs uppercase text-muted">Voor</div><div className="font-medium">{q.customer?.name}</div></div>
        {q.intro_text && <p className="mt-4 text-sm">{q.intro_text}</p>}
        <div className="mt-6 divide-y divide-line border-y border-line text-sm">
          {q.lines.map((l: any, i: number) => (
            <div key={i} className="flex justify-between gap-4 py-3"><div><div className="font-medium">{l.name}</div>{l.description && <div className="text-xs text-muted">{l.description}</div>}<div className="text-xs text-muted">{Number(l.quantity)} × {formatEUR(l.unit_price)}{l.discount_value ? ` − ${l.discount_type === "pct" ? l.discount_value + "%" : formatEUR(l.discount_value)}` : ""}</div></div><div className="num font-medium">{formatEUR(t.lines[i].lineTotalInModeAfterDiscount)}</div></div>
          ))}
        </div>
        <div className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
          {!t.docDiscount.isZero() && <div className="flex justify-between"><span>Korting</span><span className="num">− {formatEUR(t.docDiscount)}</span></div>}
          {!t.shippingNet.isZero() && <div className="flex justify-between"><span>Verzending</span><span className="num">{formatEUR(t.shippingNet)}</span></div>}
          <div className="flex justify-between"><span>Totaal excl. btw</span><span className="num">{formatEUR(t.taxExclusive)}</span></div>
          {!zero && <div className="flex justify-between"><span>Btw</span><span className="num">{formatEUR(t.vatTotal)}</span></div>}
          <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><span>Totaal</span><span className="num">{formatEUR(t.taxInclusive.plus(t.rounding))}</span></div>
          {Number(q.deposit_pct) > 0 && <div className="flex justify-between text-muted"><span>Voorschot {q.deposit_pct}%</span><span className="num">{formatEUR(t.taxInclusive.mul(q.deposit_pct).div(100))}</span></div>}
        </div>
        {q.legal_mention && <p className="mt-4 text-xs font-medium">{q.legal_mention}</p>}
        {q.terms && <details className="mt-6 text-xs text-muted"><summary className="cursor-pointer">Voorwaarden</summary><p className="mt-2 whitespace-pre-wrap">{q.terms}</p></details>}

        <div className="mt-8 border-t border-line pt-6">
          {q.status === "accepted" && <Notice tone="ok" title="Offerte goedgekeurd">Bedankt {q.accepted_name}! {s.name} neemt contact met je op.</Notice>}
          {q.status === "rejected" && <Notice tone="error" title="Offerte geweigerd">Je antwoord werd doorgegeven.</Notice>}
          {q.status === "expired" && <Notice tone="warn">Deze offerte is verlopen. Neem contact op met {s.name} ({s.email}).</Notice>}
          {(q.status === "sent" || q.status === "viewed") && (
            <div className="space-y-4">
              <Field label="Je naam (digitale handtekening)"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Opmerking (optioneel, bij weigering)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              {err && <Notice tone="error">{err}</Notice>}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button variant="primary" size="lg" loading={busy} disabled={!name.trim()} icon={<CheckCircle2 className="size-5" />} onClick={() => respond(true)}>Ik ga akkoord met deze offerte</Button>
                <Button size="lg" disabled={busy || !name.trim()} icon={<XCircle className="size-5" />} onClick={() => respond(false)}>Weigeren</Button>
              </div>
              <p className="text-xs text-muted">Door te bevestigen ga je akkoord met de offerte en de voorwaarden. Datum en naam worden geregistreerd.</p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
