import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* aangeroepen vanuit een Server Component: negeren */
        }
      },
    },
  });
}

/** Vereist een aangemelde gebruiker die schrijfrechten heeft in de organisatie. */
export async function requireOrgAccess(orgId: string, admin = false) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new HttpError(401, "Niet aangemeld");
  const { data } = await sb.from("memberships").select("role").eq("org_id", orgId).eq("user_id", user.id).maybeSingle();
  const role = data?.role as string | undefined;
  if (!role || role === "accountant" || (admin && !["owner", "admin"].includes(role))) throw new HttpError(403, "Geen toegang");
  return { sb, user, role };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function errorResponse(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  const message = e instanceof Error ? e.message : "Onbekende fout";
  return Response.json({ error: message }, { status });
}
