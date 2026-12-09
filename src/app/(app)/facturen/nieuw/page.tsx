"use client";
import { Suspense, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { insertRow } from "@/lib/data";
import { dueDateFor } from "@/lib/documents";

function Inner() {
  const org = useOrg();
  const router = useRouter();
  const params = useSearchParams();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    (async () => {
      const type = params.get("type") ?? "invoice";
      const inv = await insertRow("invoices", org.id, { doc_type: type, price_mode: org.default_price_mode, due_date: dueDateFor(org), template: org.invoice_template, payable: 0 });
      if (inv) router.replace(`/facturen/${inv.id}`);
    })();
  }, [org, router, params]);
  return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
}
export default function NewInvoice() { return <Suspense><Inner /></Suspense>; }
