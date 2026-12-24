import type { Metadata, Viewport } from "next";
import { Google_Sans_Flex } from "next/font/google";
import "./globals.css";

// wdth: a largura muda com a força da voz (src/lib/voice.ts). ROND: pontas arredondadas (globals.css).
const font = Google_Sans_Flex({ variable: "--font-app", subsets: ["latin"], axes: ["wdth", "ROND"], adjustFontFallback: false });

export const metadata: Metadata = {
  title: "Solte a Voz",
  description: "Karaokê com qualquer música: cole um link ou envie um arquivo.",
};

export const viewport: Viewport = { themeColor: "#121211" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${font.variable} antialiased`}>
      {/* Extensões do navegador mexem nos atributos do body antes do React chegar */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
