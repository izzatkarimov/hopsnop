import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { AuthProvider } from "@/components/auth/auth-provider";
import "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    template: "%s · Hopsnop",
    default: "Hopsnop",
  },
  description: "Hopsnop — a secure, content-focused social platform.",
};

export const viewport: Viewport = {
  // Lets the mobile bottom navigation respect the device safe area.
  viewportFit: "cover",
  themeColor: "#0f0e0e",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Rendered per request, so scripts carry this response's CSP nonce (see proxy.ts).
  await connection();

  return (
    <html
      lang="en"
      className="antialiased"
    >
      <body className="dot-grid min-h-dvh bg-bg font-sans text-body text-primary">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
