"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useOrg } from "@/lib/app-context";
import { insertRow, nextNumber } from "@/lib/data";

export default function NewQuote() {
  const org = useOrg();
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    (async () => {
      const number = await nextNumber(org.id, "Q");
      const valid = new Date(); valid.setDate(valid.getDate() + 30);
      const q = await insertRow("quotes", org.id, { number, price_mode: org.default_price_mode, valid_until: valid.toISOString().slice(0, 10), terms: null });
      if (q) router.replace(`/offertes/${q.id}`);
    })();
  }, [org, router]);
  return <div className="grid h-60 place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
}
