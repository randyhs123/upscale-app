import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@appica/ui-react/providers/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Al Hayaa Studio",
  description: "Studio privat untuk memperbesar foto dengan hasil siap cetak.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f8fafc",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="min-h-dvh bg-background-subtle font-sans text-foreground antialiased">
        <ThemeProvider defaultTheme="light" enableSystem>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
