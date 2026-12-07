import type { Metadata, Viewport } from "next";
import "@fontsource-variable/nunito";
import "@fontsource-variable/quicksand";
import { AuthProvider } from "@/lib/auth.tsx";
import "./globals.css";

// The app name is left blank on purpose until it's final
export const metadata: Metadata = {
  title: "Trips",
  description: "Plan, eat and settle up together on group trips.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Trips" },
  icons: { icon: "/icon-192.png", apple: "/icon-180.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F5F3EC",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <div className="app">{children}</div>
        </AuthProvider>
      </body>
    </html>
  );
}
