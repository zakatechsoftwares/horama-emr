import type { Metadata, Viewport } from "next";
import { branding } from "@/lib/branding";
import "./globals.css";
import { Providers } from "./providers";
import { Toaster } from "react-hot-toast";

export const metadata: Metadata = {
  title: { default: branding.hospital === branding.product ? branding.edition : branding.hospital + " | " + branding.edition, template: "%s | " + branding.hospital },
  description: branding.description,
  icons: { icon: branding.logo, shortcut: branding.logo, apple: branding.logo },
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body>
        <Providers>{children}</Providers>
        <Toaster
          position="top-center"
          containerStyle={{ top: "50%", bottom: "auto", transform: "translateY(-50%)", zIndex: 2147483647 }}
          toastOptions={{
            style: { background: "var(--glass-bg)", color: "var(--text)", border: "1px solid var(--border-color)", backdropFilter: "blur(12px)" },
            success: { iconTheme: { primary: "var(--green-400)", secondary: "#000" } },
            error: { iconTheme: { primary: "var(--red-400)", secondary: "#fff" } }
          }} 
        />
      </body>
    </html>
  );
}
