"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { isSignInWithEmailLink, signInWithEmailLink } from "firebase/auth";
import { auth } from "@/lib/db/client";
import { Button, Field, Input, Notice } from "@/components/ui";

/** Aanmelden via e-maillink (zonder wachtwoord). */
function Inner() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const [email, setEmail] = useState("");
  const [need, setNeed] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const finish = async (mail: string) => {
    try { await signInWithEmailLink(auth(), mail, window.location.href); localStorage.removeItem("emailForSignIn"); router.replace(next); }
    catch { setErr("De link is ongeldig of verlopen. Vraag een nieuwe aan."); }
  };
  useEffect(() => {
    if (!isSignInWithEmailLink(auth(), window.location.href)) { setErr("Ongeldige aanmeldlink."); return; }
    const stored = localStorage.getItem("emailForSignIn");
    if (stored) finish(stored); else setNeed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-4">
        {err && <Notice tone="error">{err}</Notice>}
        {need && !err && <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); finish(email); }}>
          <p className="text-sm">Bevestig je e-mailadres om aan te melden op dit toestel.</p>
          <Field label="E-mailadres"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Button variant="primary" className="w-full">Aanmelden</Button>
        </form>}
        {!need && !err && <p className="text-center text-sm text-muted">Bezig met aanmelden…</p>}
      </div>
    </main>
  );
}
export default function AuthLink() { return <Suspense><Inner /></Suspense>; }
