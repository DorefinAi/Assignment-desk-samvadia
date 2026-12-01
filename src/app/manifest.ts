import type { MetadataRoute } from "next";

// Lets the desk be installed as an app (Chrome/Edge "Install", Android "Add to home screen") with the Samvadia mark.
// The PNGs in public/ are the same mark as app/icon.svg; the maskable one has more room for Android's shapes.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Samvadia - Assignment Desk",
    short_name: "Samvadia",
    description: "Samvadia is the Vartamaan AI assignment desk: WhatsApp and Outlook intake, FTP filing and the RSS feed for Octopus.",
    start_url: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
