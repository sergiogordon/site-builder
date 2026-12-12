import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";
import "./fieldwork.css";

export const metadata: Metadata = {
  title: { default: "CrewLanding · Sites and estimates for local businesses", template: "%s" },
  description:
    "Business websites, photo estimates and AI yard designs for customer follow-up.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#193c32" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`bg-background ${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh font-sans">
        {children}
        <Toaster position="bottom-right" />
      </body>
    </html>
  );
}
