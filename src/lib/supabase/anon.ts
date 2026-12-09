import { createClient } from "@supabase/supabase-js";
/** Client zonder gebruikerssessie, enkel voor webhook-RPC's die zelf een geheim token controleren. */
export const supabaseAnon = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
export const appUrl = (req: Request) => process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
