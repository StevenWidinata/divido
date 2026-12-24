import type { Metadata, Viewport } from "next";
import { Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";
import "./globals.css";

const sofia = Sofia_Sans({ variable: "--font-sofia", subsets: ["latin"] });
const sofiaNarrow = Sofia_Sans_Extra_Condensed({ variable: "--font-sofia-narrow", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Divido: foto struk, langsung dibagi",
  description:
    "Foto struk makan bareng. Divido membaca setiap item, pajak dan service, lalu membagi tagihannya ke semua yang ikut makan.",
};

export const viewport: Viewport = {
  themeColor: "#b4d3c8",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${sofia.variable} ${sofiaNarrow.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
