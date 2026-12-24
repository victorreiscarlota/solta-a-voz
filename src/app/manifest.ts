import type { MetadataRoute } from "next";

/** Nome e ícone para quem instala o app no computador ou no celular. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Solte a Voz",
    short_name: "Solte a Voz",
    description: "Karaokê com qualquer música: cole um link ou envie um arquivo.",
    lang: "pt-BR",
    start_url: "/",
    display: "standalone",
    background_color: "#121211",
    theme_color: "#121211",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
