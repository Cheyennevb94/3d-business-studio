"use client";
import { useEffect, useRef } from "react";
import { useApp } from "@/lib/app-context";
import { supabaseBrowser } from "@/lib/supabase/client";
import { toast } from "@/components/ui";

/** Draait bij het openen van de app: terugkerende facturen als concept klaarzetten (indien ingeschakeld). Verstuurt nooit iets. */
export function AppAutomations() {
  const { org, canWrite } = useApp();
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!org || !canWrite || done.current === org.id || org.automations?.recurring_invoices === false) return;
    done.current = org.id;
    supabaseBrowser().rpc("generate_recurring_invoices", { p_org: org.id }).then(({ data, error }) => {
      if (!error && Number(data) > 0) toast.info(`${data} terugkerende factuur/facturen klaargezet als concept.`);
    });
  }, [org, canWrite]);
  return null;
}
