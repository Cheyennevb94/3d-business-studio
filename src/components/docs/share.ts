"use client";
import { toast } from "@/components/ui";
import { downloadBlob } from "@/lib/pdf/render";

/** Deelt een PDF als e-mailbijlage via het deelmenu van het toestel (Android, iOS, Windows, macOS). Valt terug op downloaden + mailto. */
export async function shareOrMail(blob: Blob, filename: string, to: string | null | undefined, subject: string, body: string) {
  const file = new File([blob], filename, { type: "application/pdf" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: subject, text: body });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
    }
  }
  downloadBlob(blob, filename);
  const href = `mailto:${encodeURIComponent(to ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + "\n\n(De PDF werd gedownload: voeg ze als bijlage toe.)")}`;
  window.location.href = href;
  toast.info("PDF gedownload. Voeg ze toe als bijlage in je e-mail.");
  return "mailto";
}

export async function printBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const w = window.open(url, "_blank");
  if (!w) { downloadBlob(blob, "document.pdf"); return; }
  setTimeout(() => { try { w.print(); } catch { /* browser toont eigen printknop */ } }, 800);
}
