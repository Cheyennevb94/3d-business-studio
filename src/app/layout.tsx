import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui";
import { SwRegister } from "@/components/shell/sw-register";

export const metadata: Metadata = {
  title: { default: "3D Business Studio", template: "%s · 3D Business Studio" },
  description: "Bedrijfsbeheer, offertes, facturatie en productie voor je 3D-printbedrijf",
  appleWebApp: { capable: true, title: "3D Studio", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#0b0f17" }, { media: "(prefers-color-scheme: light)", color: "#f6f7f9" }],
};

const themeScript = `try{var t=localStorage.getItem('theme')||'system';if(t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <Toaster />
        <SwRegister />
      </body>
    </html>
  );
}
