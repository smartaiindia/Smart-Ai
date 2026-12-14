import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "@/components/pwa-register";

export const metadata: Metadata = {
  title: "Smart AI — दृश्य परियोजना सहायक",
  description: "दुकान और फील्ड के काम के लिए हिंदी में दृश्य, आवाज़ और परियोजना सहायता।",
  applicationName: "Smart AI",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Smart AI", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }, { url: "/icon-512.png", sizes: "512x512", type: "image/png" }],
    apple: "/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#f3f6fb",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="hi">
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
