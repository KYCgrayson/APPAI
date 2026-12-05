import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { GAMES, OWN_GAME_SLUGS } from "./src/lib/games-catalog";
import { STATIC_GUIDE_ROOT, STATIC_GUIDE_SLUGS } from "./config/static-guides";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const ownGameSlugPattern = OWN_GAME_SLUGS.map((slug) =>
  slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
).join("|");

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-XSS-Protection",
    value: "1; mode=block",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      // Allow a local HTTP backend (the video-subtitle service at
      // http://localhost:8000) when ALLOW_LOCAL_HTTP_BACKEND=1 — set in
      // .env.local for local dev/prod runs on the iMac. Unset on Vercel,
      // so the real deployment stays HTTPS-only.
      process.env.ALLOW_LOCAL_HTTP_BACKEND === "1"
        ? "connect-src 'self' https: http://localhost:8000 http://127.0.0.1:8000 ws: wss:"
        : "connect-src 'self' https:",
      // media-src: <video> plays clips served by the subtitle backend
      // (clip preview in the edit phase, rendered mp4 in the done phase).
      process.env.ALLOW_LOCAL_HTTP_BACKEND === "1"
        ? "media-src 'self' blob: https: http://localhost:8000 http://127.0.0.1:8000"
        : "media-src 'self' blob: https:",
      // frame-src: allows two classes of embeds —
      //   (1) common public hosting platforms used by tools registered via
      //       the `iframe-tool` section (agents push their own deployments)
      //   (2) media/embed providers used by the `embed` section
      // frame-ancestors stays 'none' — that's who can embed US, unrelated.
      [
        "frame-src 'self'",
        // Public hosting platforms (agent-deployed tools)
        "https://*.vercel.app",
        "https://*.netlify.app",
        "https://*.pages.dev",
        "https://*.github.io",
        "https://*.web.app",
        "https://*.firebaseapp.com",
        "https://*.fly.dev",
        "https://*.onrender.com",
        "https://*.workers.dev",
        "https://*.deno.dev",
        "https://*.replit.app",
        "https://*.repl.co",
        "https://*.hf.space",
        "https://*.gradio.live",
        "https://*.streamlit.app",
        "https://*.modal.run",
        "https://*.railway.app",
        "https://*.up.railway.app",
        "https://*.glitch.me",
        "https://*.surge.sh",
        // Media / embed providers
        "https://www.instagram.com",
        "https://www.facebook.com",
        "https://www.threads.com",
        "https://www.youtube.com",
        "https://www.youtube-nocookie.com",
        "https://player.vimeo.com",
        "https://www.tiktok.com",
        "https://www.loom.com",
        "https://open.spotify.com",
        "https://codepen.io",
        "https://www.figma.com",
      ].join(" "),
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ") + ";",
  },
];

const nextConfig: NextConfig = {
  experimental: {
    // Keep the original custom 404 for unmatched URLs with multiple root layouts.
    globalNotFound: true,
  },
  outputFileTracingIncludes: {
    "/spec": ["./docs/spec/**", "./AGENT_INSTRUCTIONS.md"],
    "/spec/[topic]": ["./docs/spec/**", "./AGENT_INSTRUCTIONS.md"],
    "/llms-full.txt": ["./docs/spec/**", "./AGENT_INSTRUCTIONS.md"],
    "/spec/examples/*": ["./docs/examples/**"],
    "/p/**": ["./public/data/video-ask/*.json", "./public/data/maps/*/map.json"],
    "/games/*/runtime": ["./public/games/**/index.html"],
  },
  // Keep Next's default slash redirect except at the GTA 6 index.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [{
      source: `/:path((?!${STATIC_GUIDE_ROOT.slice(1)}/$).+)/`,
      destination: "/:path",
      permanent: true,
    }];
  },
  // The handler reads the existing static index (three puzzle slugs share it)
  // and injects platform navigation without moving the game into an iframe.
  async rewrites() {
    return {
      beforeFiles: [
        ...[STATIC_GUIDE_ROOT, `${STATIC_GUIDE_ROOT}/`].map(source => ({
          source,
          destination: `${STATIC_GUIDE_ROOT}/index.html`,
        })),
        {
          source: `${STATIC_GUIDE_ROOT}/:slug(${STATIC_GUIDE_SLUGS.join("|")})`,
          destination: `${STATIC_GUIDE_ROOT}/:slug.html`,
        },
        {
          source: `/games/:slug(${ownGameSlugPattern})/play`,
          destination: "/games/:slug/runtime",
        },
      ],
    };
  },
  async headers() {
    return [
      ...OWN_GAME_SLUGS.filter(slug => GAMES.some(game => game.buildSlug === slug)).map(slug => ({
        source: `/games/${slug}/index.html`,
        headers: [{ key: "X-Robots-Tag", value: "noindex, follow" }],
      })),
      {
        // Map tiles are regenerated rarely; let browsers and the CDN reuse them.
        source: "/data/maps/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
