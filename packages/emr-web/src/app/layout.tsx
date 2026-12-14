import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";
import { Toaster } from "react-hot-toast";

// Zakatech EMR Cloud serves many hospitals, so its tab title and icon are its own.
const CLOUD = process.env.NEXT_PUBLIC_CLOUD_MODE === "on";
const NAME = CLOUD ? "Zakatech EMR Cloud" : "Horama Specialist Hospital";
const ICON = CLOUD ? "/cloud-hospital.svg" : "/logo.jpg";

export const metadata: Metadata = {
  title: { default: CLOUD ? NAME : `${NAME} EMR`, template: `%s | ${NAME}` },
  description: `Comprehensive hospital EMR system for managing patients, clinical notes, pharmacy, and billing${CLOUD ? "" : " for " + NAME}.`,
  icons: {
    icon: ICON,
    shortcut: ICON,
    apple: ICON,
  },
  // Search Console URL-prefix verification for the Railway subdomain — needed
  // to add it as an Authorized domain on the Google OAuth consent screen
  // (DNS-based domain verification isn't possible since Railway, not us,
  // controls up.railway.app's DNS).
  verification: {
    google: "7Gu41jCdT-AfVFUrqcbm219wH88otxfqP3-rmYKauJo",
  },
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
