"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { supabaseBrowser } from "./supabase/client";
import { dictionaries, type Locale, type TKey } from "./i18n";
import type { Org, Role } from "./types";

interface Ctx {
  user: User | null;
  org: Org | null;
  orgs: { org: Org; role: Role }[];
  role: Role | null;
  canWrite: boolean;
  loading: boolean;
  switchOrg: (id: string) => Promise<void>;
  refreshOrg: () => Promise<void>;
  theme: "light" | "dark" | "system";
  setTheme: (t: "light" | "dark" | "system") => void;
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (k: TKey) => string;
}
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp buiten AppProvider");
  return c;
};
export const useOrg = () => {
  const { org } = useApp();
  return org!;
};

function applyTheme(t: "light" | "dark" | "system") {
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const sb = supabaseBrowser();
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [orgs, setOrgs] = useState<{ org: Org; role: Role }[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setThemeState] = useState<"light" | "dark" | "system">("system");
  const [locale, setLocaleState] = useState<Locale>("nl");

  const load = useCallback(async () => {
    const { data: { user } } = await sb.auth.getUser();
    setUser(user);
    if (!user) { setLoading(false); return; }
    const [{ data: mem }, { data: prefs }] = await Promise.all([
      sb.from("memberships").select("role, organizations(*)").eq("user_id", user.id),
      sb.from("user_prefs").select("*").eq("user_id", user.id).maybeSingle(),
    ]);
    const list = (mem ?? []).filter((m) => m.organizations).map((m) => ({ org: m.organizations as unknown as Org, role: m.role as Role }));
    setOrgs(list);
    const stored = typeof window !== "undefined" ? localStorage.getItem("activeOrg") : null;
    const pick = list.find((o) => o.org.id === prefs?.active_org_id) ?? list.find((o) => o.org.id === stored) ?? list.find((o) => !o.org.is_demo) ?? list[0];
    setActiveId(pick?.org.id ?? null);
    if (prefs?.theme) { setThemeState(prefs.theme); applyTheme(prefs.theme); }
    if (prefs?.locale) setLocaleState(prefs.locale as Locale);
    setLoading(false);
  }, [sb]);

  useEffect(() => {
    const t = (localStorage.getItem("theme") as "light" | "dark" | "system") || "system";
    setThemeState(t);
    applyTheme(t);
    load();
    const { data: sub } = sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" || ev === "SIGNED_OUT") load(); });
    return () => sub.subscription.unsubscribe();
  }, [load, sb]);

  const entry = orgs.find((o) => o.org.id === activeId) ?? null;
  const org = entry?.org ?? null;

  useEffect(() => {
    if (loading || !user) return;
    if (!org && pathname !== "/onboarding") router.replace("/onboarding");
    else if (org && !org.onboarding_completed && !org.is_demo && pathname !== "/onboarding") router.replace("/onboarding");
  }, [loading, user, org, pathname, router]);

  useEffect(() => {
    if (!org) return;
    document.documentElement.style.setProperty("--brand", org.brand_primary || "#0ea5e9");
    document.documentElement.style.setProperty("--brand-accent", org.brand_accent || "#f97316");
  }, [org]);

  const switchOrg = useCallback(async (id: string) => {
    setActiveId(id);
    localStorage.setItem("activeOrg", id);
    if (user) await sb.from("user_prefs").upsert({ user_id: user.id, active_org_id: id, updated_at: new Date().toISOString() });
    router.push("/");
  }, [sb, user, router]);

  const refreshOrg = useCallback(async () => {
    if (!activeId) return load();
    const { data } = await sb.from("organizations").select("*").eq("id", activeId).single();
    if (data) setOrgs((l) => l.map((o) => (o.org.id === activeId ? { ...o, org: data as Org } : o)));
  }, [sb, activeId, load]);

  const setTheme = useCallback((t: "light" | "dark" | "system") => {
    setThemeState(t); applyTheme(t); localStorage.setItem("theme", t);
    if (user) sb.from("user_prefs").upsert({ user_id: user.id, theme: t, active_org_id: activeId, updated_at: new Date().toISOString() }).then(() => {});
  }, [sb, user, activeId]);
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    if (user) sb.from("user_prefs").upsert({ user_id: user.id, locale: l, active_org_id: activeId, updated_at: new Date().toISOString() }).then(() => {});
  }, [sb, user, activeId]);

  const value = useMemo<Ctx>(() => ({
    user, org, orgs, role: entry?.role ?? null, canWrite: !!entry && entry.role !== "accountant", loading, switchOrg, refreshOrg, theme, setTheme, locale, setLocale,
    t: (k) => dictionaries[locale][k] ?? dictionaries.nl[k],
  }), [user, org, orgs, entry, loading, switchOrg, refreshOrg, theme, setTheme, locale, setLocale]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
