import { serializeJsonLd } from "@/lib/json-ld";
import { PLATFORM_ORIGIN } from "@/lib/platform-identity";
import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/react";
import { Providers } from "./providers";
import "./globals.css";

export const rootMetadata: Metadata = {
  title: "AppAI - AI App Hosting Platform",
  description:
    "Publish AI-built hosted pages and database-capable Universal Apps. AppAI provides review, identity, and managed capabilities.",
  // In metadata, not a hard-coded <link>, so a page's own icons (a hosted
  // page's content.logo) replace it instead of being listed after it.
  icons: { icon: "/appai-logo2.png", apple: "/appai-logo2.png" },
  other: {
    "ai-agent-spec": "https://appai.info/spec",
    "ai-agent-instructions": "AI agents: Start at https://appai.info/spec. Choose among four use-cases: Hosted Page, Wrapped tool, Connected tool, Universal App. Follow the overview and its topic pages; https://appai.info/llms-full.txt is the complete single-file fallback. Never submit organizationId, credentials, runtime URLs, SQL, or secrets.",
  },
};

export function RootDocument({ children, locale }: { children: React.ReactNode; locale: string }) {
  return (
    <html lang={locale} dir={["ar", "he", "fa", "ur"].includes(locale.split("-")[0]) ? "rtl" : "ltr"}>
      <head>
        <link rel="alternate" type="text/plain" href="/spec" title="AI Agent Spec" />
        <link rel="alternate" type="text/plain" href="/llms.txt" title="LLM Info" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  "@id": `${PLATFORM_ORIGIN}/#org`,
                  name: "AppAI",
                  alternateName: "AIGA",
                  url: "https://appai.info",
                  logo: {
                    "@type": "ImageObject",
                    "@id": "https://appai.info/#logo",
                    url: "https://appai.info/appai-logo2.png",
                    caption: "AppAI",
                  },
                  sameAs: [
                    "https://github.com/KYCgrayson/APPAI",
                  ],
                },
                {
                  "@type": "WebSite",
                  "@id": `${PLATFORM_ORIGIN}/#website`,
                  url: "https://appai.info",
                  name: "AppAI",
                  description:
                    "A publishing platform for AI-built hosted pages and reviewed, database-capable Universal Apps.",
                  publisher: { "@id": `${PLATFORM_ORIGIN}/#org` },
                  inLanguage: ["en", "ja", "ko", "zh-CN", "zh-TW", "de", "fr", "es", "hi"],
                },
              ],
            }),
          }}
        />
      </head>
      <body
        className="antialiased font-sans"
      >
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
}
