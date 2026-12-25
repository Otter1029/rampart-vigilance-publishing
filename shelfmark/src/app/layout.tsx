// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { brandTitle } from "@/lib/brand";
import { PwaRegister } from "@/components/PwaRegister";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: brandTitle("The Printed Page"),
  description: "Inventory, used-book intake, purchasing, and Square export for independent bookstores. Rampart Vigilance Publishing LLC.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/cypressbound.svg",
    apple: "/icons/cypressbound-192.png",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
  themeColor: "#173B2D",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable} antialiased`}>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
