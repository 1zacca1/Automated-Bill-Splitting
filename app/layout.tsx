import type { Metadata, Viewport } from "next";
import { t } from "@/lib/strings";
import "./globals.css";

export const metadata: Metadata = {
  title: t.appName,
  description: t.tagline,
  // iOS would otherwise turn amounts into phone links.
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#11191a",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
