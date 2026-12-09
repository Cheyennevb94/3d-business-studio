import { etsyConfigured } from "@/lib/integrations/etsy";
export async function GET() { return Response.json({ configured: etsyConfigured() }); }
