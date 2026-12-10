"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  LayoutDashboard, Users, FileText, Receipt, KanbanSquare, CalendarClock, Calculator, Package, Printer, Boxes, Wallet, Landmark, Download, Send,
  ShoppingBag, Settings, Plus, Menu, X, Moon, Sun, Monitor, FlaskConical, LogOut, Search, Loader2,
} from "lucide-react";
import { useApp } from "@/lib/app-context";
import { auth } from "@/lib/db/client";
import { signOut } from "firebase/auth";
import { cn } from "@/components/ui";
import type { TKey } from "@/lib/i18n";
import { GlobalSearch } from "./search";
import { AppAutomations } from "./automations";

const NAV: { group: TKey; items: { href: string; key: TKey; icon: typeof Users }[] }[] = [
  { group: "dashboard", items: [{ href: "/", key: "dashboard", icon: LayoutDashboard }] },
  { group: "sales", items: [
    { href: "/klanten", key: "customers", icon: Users },
    { href: "/offertes", key: "quotes", icon: FileText },
    { href: "/facturen", key: "invoices", icon: Receipt },
    { href: "/bestellingen", key: "orders", icon: KanbanSquare },
  ] },
  { group: "production_group", items: [
    { href: "/calculator", key: "calculator", icon: Calculator },
    { href: "/planning", key: "planning", icon: CalendarClock },
    { href: "/producten", key: "products", icon: Package },
    { href: "/printers", key: "printers", icon: Printer },
    { href: "/voorraad", key: "inventory", icon: Boxes },
  ] },
  { group: "finance", items: [
    { href: "/betalingen", key: "payments", icon: Wallet },
    { href: "/uitgaven", key: "expenses", icon: Landmark },
    { href: "/btw", key: "vat", icon: Landmark },
    { href: "/peppol", key: "peppol", icon: Send },
    { href: "/etsy", key: "etsy", icon: ShoppingBag },
    { href: "/export", key: "exports", icon: Download },
  ] },
];

const QUICK: { href: string; key: TKey; icon: typeof Users }[] = [
  { href: "/klanten?nieuw=1", key: "newCustomer", icon: Users },
  { href: "/offertes/nieuw", key: "newQuote", icon: FileText },
  { href: "/bestellingen?nieuw=1", key: "newOrder", icon: KanbanSquare },
  { href: "/facturen/nieuw", key: "newInvoice", icon: Receipt },
  { href: "/calculator", key: "newCalc", icon: Calculator },
];

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

export function Shell({ children }: { children: ReactNode }) {
  const { org, orgs, t, theme, setTheme, locale, setLocale, switchOrg, loading, user } = useApp();
  const path = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quick, setQuick] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  if (loading || !org) {
    return <div className="grid min-h-dvh place-items-center"><Loader2 className="size-6 animate-spin text-muted" /></div>;
  }
  const demo = orgs.find((o) => o.org.is_demo);
  const prod = orgs.find((o) => !o.org.is_demo);

  const nav = (
    <nav className="flex flex-col gap-5 px-3 py-4">
      {NAV.map((g) => (
        <div key={g.group}>
          {g.group !== "dashboard" && <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{t(g.group)}</div>}
          <div className="flex flex-col gap-0.5">
            {g.items.map((it) => (
              <Link key={it.href} href={it.href} onClick={() => setMobileOpen(false)}
                className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition",
                  isActive(path, it.href) ? "bg-brand/10 text-brand" : "text-fg/80 hover:bg-panel2 hover:text-fg")}>
                <it.icon className="size-4" />{t(it.key)}
              </Link>
            ))}
          </div>
        </div>
      ))}
      <Link href="/instellingen" onClick={() => setMobileOpen(false)} className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium", isActive(path, "/instellingen") ? "bg-brand/10 text-brand" : "text-fg/80 hover:bg-panel2")}>
        <Settings className="size-4" />{t("settings")}
      </Link>
    </nav>
  );

  const footer = (
    <div className="space-y-2 border-t border-line p-3">
      <button
        onClick={async () => {
          if (org.is_demo && prod) return switchOrg(prod.org.id);
          if (demo) return switchOrg(demo.org.id);
          router.push("/instellingen?tab=demo");
        }}
        className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium", org.is_demo ? "bg-amber-500/15 text-amber-600 dark:text-amber-300" : "hover:bg-panel2")}
      >
        <FlaskConical className="size-4" />{org.is_demo ? "Demomodus actief – terug" : t("demoMode")}
      </button>
      <div className="flex items-center gap-1">
        {(["light", "dark", "system"] as const).map((m) => {
          const I = m === "light" ? Sun : m === "dark" ? Moon : Monitor;
          return <button key={m} onClick={() => setTheme(m)} aria-label={m} className={cn("rounded-md p-2", theme === m ? "bg-panel2 text-brand" : "text-muted hover:bg-panel2")}><I className="size-4" /></button>;
        })}
        <select value={locale} onChange={(e) => setLocale(e.target.value as "nl" | "en" | "fr")} className="ml-auto rounded-md border border-line bg-panel px-1.5 py-1 text-xs">
          <option value="nl">NL</option><option value="en">EN</option><option value="fr">FR</option>
        </select>
        <button title={t("logout")} onClick={async () => { await signOut(auth()); router.replace("/login"); }} className="rounded-md p-2 text-muted hover:bg-panel2"><LogOut className="size-4" /></button>
      </div>
      <div className="truncate px-1 text-[11px] text-muted">{user?.email}</div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      {org.is_demo && <div className="sticky top-0 z-40 bg-amber-500 px-4 py-1 text-center text-xs font-semibold text-black">DEMOMODUS – fictieve gegevens, geen echte facturen</div>}
      {/* desktop zijbalk */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-panel lg:flex">
        <Brand name={org.name} />
        <div className="px-3"><button onClick={() => setSearchOpen(true)} className="flex w-full items-center gap-2 rounded-lg border border-line bg-panel2 px-3 py-2 text-sm text-muted"><Search className="size-4" />{t("search")}<kbd className="ml-auto text-[10px]">Ctrl K</kbd></button></div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {footer}
      </aside>
      {/* mobiele kop */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-panel/90 px-3 backdrop-blur lg:hidden">
        <button onClick={() => setMobileOpen(true)} className="rounded-md p-2" aria-label="Menu"><Menu className="size-5" /></button>
        <div className="truncate font-semibold">{org.name}</div>
        <button onClick={() => setSearchOpen(true)} className="ml-auto rounded-md p-2" aria-label="Zoeken"><Search className="size-5" /></button>
      </header>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col bg-panel shadow-xl">
            <div className="flex items-center justify-between pr-2"><Brand name={org.name} /><button onClick={() => setMobileOpen(false)} className="p-2"><X className="size-5" /></button></div>
            <div className="flex-1 overflow-y-auto">{nav}</div>
            {footer}
          </div>
        </div>
      )}
      <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-5 sm:px-6 lg:pb-12 lg:pt-8">{children}</main>

      {/* centrale knop */}
      <div className="fixed bottom-20 right-4 z-40 lg:bottom-6 lg:right-6">
        {quick && (
          <div className="mb-3 flex flex-col items-end gap-2">
            {QUICK.map((q) => (
              <Link key={q.href} href={q.href} onClick={() => setQuick(false)} className="flex items-center gap-2 rounded-full border border-line bg-panel px-4 py-2 text-sm font-medium shadow-lg hover:bg-panel2">
                <q.icon className="size-4 text-brand" />{t(q.key)}
              </Link>
            ))}
          </div>
        )}
        <button onClick={() => setQuick((v) => !v)} aria-label={t("new")} className="ml-auto flex size-14 items-center justify-center rounded-full bg-brand text-white shadow-xl transition hover:brightness-110">
          <Plus className={cn("size-6 transition", quick && "rotate-45")} />
        </button>
      </div>

      {/* mobiele navigatie */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-panel/95 backdrop-blur lg:hidden">
        {[
          { href: "/", icon: LayoutDashboard, key: "dashboard" as TKey },
          { href: "/bestellingen", icon: KanbanSquare, key: "orders" as TKey },
          { href: "/facturen", icon: Receipt, key: "invoices" as TKey },
          { href: "/calculator", icon: Calculator, key: "calculator" as TKey },
          { href: "/klanten", icon: Users, key: "customers" as TKey },
        ].map((it) => (
          <Link key={it.href} href={it.href} className={cn("flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium", isActive(path, it.href) ? "text-brand" : "text-muted")}>
            <it.icon className="size-5" /><span className="max-w-16 truncate">{t(it.key)}</span>
          </Link>
        ))}
      </nav>
      <GlobalSearch open={searchOpen} setOpen={setSearchOpen} />
      <AppAutomations />
    </div>
  );
}

function Brand({ name }: { name: string }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-5 py-4">
      <img src="/icons/icon-192.png" alt="" className="size-8 rounded-lg" />
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{name}</div>
        <div className="text-[11px] text-muted">3D Business Studio</div>
      </div>
    </Link>
  );
}
