import type { Metadata, Viewport } from "next";
import { Bodoni_Moda, Jost } from "next/font/google";
import InstallHint from "@/components/app/InstallHint";
import PageLoader from "@/components/app/PageLoader";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import "@/app/theme.css";

// Les deux écritures du logo : Jost pour tout le texte, Bodoni Moda pour les prix.
const jost = Jost({ subsets: ["latin"], variable: "--jost" });
const bodoni = Bodoni_Moda({ subsets: ["latin"], variable: "--bodoni" });

const shareImage = { url: "/share.jpg", width: 1200, height: 630, alt: "Click Location 971 : shampouineuses, nettoyeurs haute pression et vapeur à louer en Guadeloupe" };

export const metadata: Metadata = {
  // Même adresse que le sitemap et les données structurées (lib/site.ts).
  metadataBase: new URL(SITE_URL),
  // Les pages donnent leur seul nom : « Réserver » devient « Réserver : Click Location 971 ».
  title: { default: SITE_TITLE, template: `%s : ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "fr_FR",
    title: SITE_TITLE,
    description: "Shampouineuses, haute pression et vapeur à la journée à Baie-Mahault, dès 30 €.",
    images: [shareImage],
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION, images: [shareImage.url] },
  // Google n'affiche que les favicons carrés dont le côté est un multiple de 48 px : 192 = 4 × 48 (l'ancien icon.png faisait 256 px).
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icons/favicon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/apple-180.png",
  },
  appleWebApp: { capable: true, title: SITE_NAME },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${jost.variable} ${bodoni.variable}`}>
      <body>
        {children}
        <PageLoader />
        <InstallHint />
      </body>
    </html>
  );
}
