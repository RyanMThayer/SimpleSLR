import type { MetadataRoute } from "next";

// Web app manifest: the name and icons used when the site is added to a
// phone's home screen or installed as an app, so those never fall back
// to a generic browser or Vercel image.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SimpleSLR",
    short_name: "SimpleSLR",
    description:
      "Collaborative systematic literature reviews: PRISMA screening, snowballing, and the Webster and Watson concept matrix.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f4",
    theme_color: "#2b4466",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
