import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "3D Business Studio",
    short_name: "3D Studio",
    description: "Bedrijfsbeheer en facturatie voor je 3D-printbedrijf",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0b0f17",
    theme_color: "#0b0f17",
    lang: "nl-BE",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Nieuwe factuur", url: "/facturen/nieuw" },
      { name: "Nieuwe offerte", url: "/offertes/nieuw" },
      { name: "Prijscalculator", url: "/calculator" },
    ],
  };
}
