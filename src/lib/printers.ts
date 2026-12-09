import { D } from "./core/money";
export const PRINTER_STATUS: Record<string, { label: string; tone: string }> = { available: { label: "Beschikbaar", tone: "green" }, printing: { label: "Aan het printen", tone: "violet" }, maintenance: { label: "Onderhoud", tone: "amber" }, offline: { label: "Offline", tone: "gray" } };
export function machineCostPerHour(p: Record<string, unknown>, kwh: number) {
  const dep = D(p.lifetime_hours as number).gt(0) ? D(p.purchase_price as number).div(D(p.lifetime_hours as number)) : D(0);
  return D(p.power_w as number).div(1000).mul(kwh).plus(dep).plus(D(p.maintenance_per_hour as number)).plus(D(p.wear_per_hour as number));
}
