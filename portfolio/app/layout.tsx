import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/components/ThemeProvider";
import localFont from "next/font/local";
import SketchbookLayout from "@/components/SketchbookLayout";
import Navigation from "@/components/Navigation";
import RouteScrollSurface from "@/components/RouteScrollSurface";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Analytics } from "@/components/Analytics";
import DeferredEnhancements from "@/components/DeferredEnhancements";
import EagerEnhancements from "@/components/EagerEnhancements";
import { Z_INDEX } from "@/lib/designTokens";
import { PERSONAL_LINKS, SITE } from "@/lib/links";
import { LOOK_BOOT_SNIPPET, TEXTURE_PRELOAD_SNIPPET } from "@/lib/lookBoot";
import { OG_IMAGE, SITE_DESCRIPTION } from "@/lib/pageMetadata";
import "./globals.css";
import "./motion.css";
import "./look.css";

// Self-hosted latin subsets, served from the same origin.
const patrickHand = localFont({
  src: "./fonts/patrick-hand-latin-400.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-patrick-hand",
  display: "swap", // Prevent FOIT for faster text rendering
});

const firaCode = localFont({
  src: "./fonts/fira-code-latin-400.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-fira-code",
  preload: false,
  display: "swap",
  // The default Arial-metric fallback is proportional; fall through to the monospace stack in @theme instead.
  adjustFontFallback: false,
});

// Optional clean reading face (Settings > Reading font); only downloaded once a page renders text in it.
const atkinson = localFont({
  src: "./fonts/atkinson-hyperlegible-next-latin-400.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-atkinson",
  preload: false,
  display: "swap",
});

const STRUCTURED_DATA_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE.url}/#website`,
      "url": SITE.url,
      "name": SITE.name,
      "alternateName": ["Dhruv Mishra Portfolio", SITE.title, "whoisdhruv.com"],
      "description": SITE_DESCRIPTION,
      "inLanguage": "en",
      "publisher": { "@id": `${SITE.url}/#person` }
    },
    {
      "@type": "Person",
      "@id": `${SITE.url}/#person`,
      "name": SITE.name,
      "url": SITE.url,
      "jobTitle": "Software Engineer",
      "worksFor": { "@type": "Organization", "name": "Microsoft", "url": "https://www.microsoft.com" },
      "description": "Software engineer at Microsoft who builds production AI agents and the Azure backend services they run on.",
      "image": `${SITE.url}/resources/aboutPhoto.webp`,
      "email": PERSONAL_LINKS.email.replace(/^mailto:/, ''),
      "address": { "@type": "PostalAddress", "addressLocality": "Noida", "addressCountry": "IN" },
      "alumniOf": {
        "@type": "CollegeOrUniversity",
        "name": "Indraprastha Institute of Information Technology Delhi (IIIT-Delhi)",
        "url": "https://www.iiitd.ac.in"
      },
      "knowsAbout": ["AI agents", "LLM agents", "Model Context Protocol (MCP)", "Retrieval-augmented generation", "Voice AI", "Azure", "Distributed systems", "Backend engineering", "Performance optimization", "C#", "TypeScript", "Python", "C++"],
      "sameAs": [PERSONAL_LINKS.linkedin, PERSONAL_LINKS.github, PERSONAL_LINKS.codeforces]
    }
  ]
});

const SITE_PREFS_BOOTSTRAP = `(()=>{try{const r=localStorage.getItem('dhruv-admin-prefs');const p=r?JSON.parse(r):{};const o=p&&typeof p==='object'&&!Array.isArray(p)?p:{};const e=document.documentElement;${LOOK_BOOT_SNIPPET};const n=navigator,c=n.connection;(n.deviceMemory||8)<=2||(n.hardwareConcurrency||8)<=2||c&&c.saveData||matchMedia('(prefers-reduced-data: reduce)').matches?e.dataset.lite='':delete e.dataset.lite;const s=o.paperStock;(s==='blueprint'||s==='kraft'||s==='sage')?e.dataset.paperStock=s:delete e.dataset.paperStock;const b=(k,d)=>typeof o[k]==='boolean'?o[k]:d;b('paperGrain',true)?e.dataset.prefPaper='on':delete e.dataset.prefPaper;${TEXTURE_PRELOAD_SNIPPET};b('tapeEffects',true)?e.dataset.prefTape='on':delete e.dataset.prefTape;b('sketchOutlines',true)?e.dataset.prefSketch='on':delete e.dataset.prefSketch;o.readingFont==='clean'?e.dataset.readingFont='clean':delete e.dataset.readingFont;o.motionPreference==='system'?delete e.dataset.motion:o.motionPreference==='reduced'||o.motionPreference==='full'?e.dataset.motion=o.motionPreference:e.dataset.motion='full';const m=e.dataset.motion;m==='reduced'||(m!=='full'&&matchMedia('(prefers-reduced-motion: reduce)').matches)?e.dataset.reducedMotion='':delete e.dataset.reducedMotion;}catch{const e=document.documentElement,o={};${LOOK_BOOT_SNIPPET};delete e.dataset.paperStock;e.dataset.prefPaper='on';e.dataset.prefTape='on';e.dataset.prefSketch='on';e.dataset.motion='full';}})();`;

// viewport-fit=cover lets fixed disco layers reach the safe area; zoom stays enabled for accessibility.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // The site opens on the green chalkboard whatever the OS theme, so the browser chrome matches the board.
  themeColor: '#213a30',
};

const HOME_TITLE = "Dhruv Mishra | Software Engineer at Microsoft, AI Agents";

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: SITE_DESCRIPTION,
  keywords: ["Dhruv Mishra", "Software Engineer", "Microsoft", "AI Agents", "LLM Agents", "MCP", "Model Context Protocol", "Voice AI", "RAG", "Azure", "Backend Engineer", "Distributed Systems", "C#", "TypeScript", "Python", "Competitive Programming"],
  authors: [{ name: SITE.name, url: PERSONAL_LINKS.linkedin }],
  creator: "Dhruv Mishra",
  publisher: "Dhruv Mishra",
  metadataBase: new URL(SITE.url),
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32', type: 'image/x-icon' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  alternates: {
    canonical: '/',
    types: { 'text/markdown': '/index.md' },
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: SITE.url,
    title: HOME_TITLE,
    description: SITE_DESCRIPTION,
    siteName: SITE.name,
    // 1200x630 sketchbook card generated from /resources/aboutPhoto.webp.
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: HOME_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${patrickHand.variable} ${firaCode.variable} ${atkinson.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SITE_PREFS_BOOTSTRAP }} />
        {/* JokeAPI: dns-prefetch only (non-critical, used on-demand by terminal) */}
        <link rel="dns-prefetch" href="https://v2.jokeapi.dev" />
        <link rel="manifest" href="/manifest.json" />
        {/* theme-color meta tags are emitted by the `viewport` export above. */}

        {/* Structured Data (JSON-LD) for SEO */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: STRUCTURED_DATA_LD }}
        />
      </head>
      <body className="antialiased">
        <Analytics />
        <ErrorBoundary>
          <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
            <div role="status" className="route-loading pointer-events-none fixed font-hand text-lg shadow-sticker" style={{ zIndex: Z_INDEX.toast }}>
              Loading page…
            </div>
            <SketchbookLayout>
              <Navigation />
              <RouteScrollSurface>{children}</RouteScrollSurface>
            </SketchbookLayout>
            <EagerEnhancements />
            <DeferredEnhancements />
          </ThemeProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
