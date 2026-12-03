import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
// IBM Plex, self hosted through @fontsource so the CSP stays closed:
// Sans is the UI face, Serif carries headings and paper titles, Mono
// carries stats, hotkeys, and identifiers.
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-serif/400.css";
import "@fontsource/ibm-plex-serif/400-italic.css";
import "@fontsource/ibm-plex-serif/500.css";
import "@fontsource/ibm-plex-serif/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";

const description =
  "Collaborative systematic literature reviews: PRISMA screening, snowballing, and the Webster and Watson concept matrix.";

// The icons (favicon.ico, icon.svg, apple-icon.png), the link preview
// image (opengraph-image.png), and the web app manifest live as file
// conventions in this folder; Next adds their tags automatically.
// metadataBase makes the preview image URL absolute, which link
// previews in chat apps and social sites require.
export const metadata: Metadata = {
  metadataBase: new URL("https://simpleslr.de"),
  title: "SimpleSLR",
  description,
  applicationName: "SimpleSLR",
  openGraph: {
    type: "website",
    siteName: "SimpleSLR",
    title: "SimpleSLR",
    description,
    url: "/",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "SimpleSLR",
    description,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        {/* Applies the stored theme (or the OS preference) before first
            paint, so there is no light flash when dark is chosen; also
            lifts dark mode while printing so paper output is always
            light, restoring it afterward. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){try{var c=document.documentElement.classList;var t=localStorage.getItem("theme");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);c.toggle("dark",d);window.addEventListener("beforeprint",function(){if(c.contains("dark")){c.add("print-was-dark");c.remove("dark");}});window.addEventListener("afterprint",function(){if(c.contains("print-was-dark")){c.add("dark");c.remove("print-was-dark");}});}catch(e){}})();',
          }}
        />
        {children}
        {/* Cookieless, first-party page view stats (served from
            /_vercel/insights on this origin, so the CSP needs no change). */}
        <Analytics />
      </body>
    </html>
  );
}
