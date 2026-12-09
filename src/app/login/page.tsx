"use client";
import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Field, Input, Notice, Tabs } from "@/components/ui";

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/";
  const [mode, setMode] = useState<"password" | "magic" | "signup" | "reset">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(params.get("error") ? { tone: "error", text: "Aanmelden mislukt. Probeer opnieuw." } : null);
  const sb = supabaseBrowser();
  const redirectUrl = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === "password") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace(next);
      } else if (mode === "signup") {
        if (password.length < 10) throw new Error("Kies een wachtwoord van minstens 10 tekens.");
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirectUrl() } });
        if (error) throw error;
        if (data.session) router.replace("/onboarding");
        else setMsg({ tone: "ok", text: "Bevestig je e-mailadres via de link die we je stuurden." });
      } else if (mode === "magic") {
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectUrl(), shouldCreateUser: false } });
        if (error) throw error;
        setMsg({ tone: "ok", text: "Check je mailbox voor de aanmeldlink." });
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=/instellingen?tab=account` });
        if (error) throw error;
        setMsg({ tone: "ok", text: "Je ontvangt een e-mail om je wachtwoord opnieuw in te stellen." });
      }
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof Error ? err.message : "Er ging iets mis." });
    } finally { setBusy(false); }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-[#0b0f17] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="grid-bg absolute inset-0 opacity-[.07]" />
        <div className="relative flex items-center gap-3"><img src="/icons/icon-192.png" className="size-10 rounded-xl" alt="" /><span className="font-semibold">3D Business Studio</span></div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Van printbed tot betaalde factuur, in één app.</h1>
          <p className="mt-4 text-white/60">Offertes, Belgische facturatie met Peppol, btw-berekening, 3D-prijscalculator, voorraad en productieplanning.</p>
        </div>
        <div className="relative text-xs text-white/40">Je gegevens staan in een beveiligde EU-database.</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div className="lg:hidden"><img src="/icons/icon-192.png" className="mb-4 size-12 rounded-xl" alt="" /></div>
          <h2 className="text-2xl font-semibold tracking-tight">{mode === "signup" ? "Account aanmaken" : mode === "reset" ? "Wachtwoord vergeten" : "Aanmelden"}</h2>
          <Tabs value={mode} onChange={setMode} tabs={[{ value: "password", label: "Wachtwoord" }, { value: "magic", label: "E-maillink" }, { value: "signup", label: "Registreren" }]} />
          {msg && <Notice tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</Notice>}
          <Field label="E-mailadres"><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {(mode === "password" || mode === "signup") && (
            <Field label="Wachtwoord" hint={mode === "signup" ? "Minstens 10 tekens." : undefined}>
              <Input type="password" required autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          )}
          <Button variant="primary" className="w-full" size="lg" loading={busy}>{mode === "signup" ? "Account aanmaken" : mode === "magic" ? "Stuur aanmeldlink" : mode === "reset" ? "Stuur resetlink" : "Aanmelden"}</Button>
          {mode === "password" && <button type="button" onClick={() => setMode("reset")} className="w-full text-center text-sm text-muted hover:text-fg">Wachtwoord vergeten?</button>}
        </form>
      </div>
    </main>
  );
}
export default function Login() { return <Suspense><LoginInner /></Suspense>; }
