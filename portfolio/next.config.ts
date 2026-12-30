import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import type { NextConfig } from "next";
import {
  CONTENT_SECURITY_POLICY,
  DEVELOPMENT_CONTENT_SECURITY_POLICY,
} from "./lib/contentSecurityPolicy";

const contentSecurityPolicy = process.env.NODE_ENV === "development"
  ? DEVELOPMENT_CONTENT_SECURITY_POLICY
  : CONTENT_SECURITY_POLICY;

// Absolute path to this config file's directory. This pins the Next.js workspace
// root so a stray parent lockfile can never flip auto-detection and emit the
// standalone build to the wrong tree. See:
// https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#root-directory
const CONFIG_DIR: string = (() => {
  if (typeof __dirname === "string") return __dirname;
  // `__dirname` is always provided by Next's config loader in practice. This
  // fallback only runs in edge runtimes we don't use; assert loudly rather
  // than silently resolving to the wrong cwd (which would defeat the whole
  // purpose of pinning `turbopack.root`).
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "next.config.ts"))) return cwd;
  const candidate = path.join(cwd, "portfolio");
  if (fs.existsSync(path.join(candidate, "next.config.ts"))) return candidate;
  throw new Error(
    "[next.config.ts] Cannot resolve CONFIG_DIR: __dirname is unavailable and neither cwd nor cwd/portfolio contains next.config.ts. Run the build from the portfolio/ directory.",
  );
})();

function resolveBuildId(): string {
  const explicitBuildId =
    process.env.NEXT_BUILD_ID ??
    process.env.GITHUB_SHA ??
    process.env.VERCEL_GIT_COMMIT_SHA ??
    process.env.CF_PAGES_COMMIT_SHA;

  if (explicitBuildId) {
    return explicitBuildId.trim();
  }

  try {
    return execSync("git rev-parse HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "local-build";
  }
}

const BUILD_ID = resolveBuildId();

const SITE_VERSION: string = JSON.parse(
  fs.readFileSync(path.join(CONFIG_DIR, "package.json"), "utf8"),
).version;

const devAllowedOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_SITE_VERSION: SITE_VERSION,
  },
  // Standalone output for minimal server footprint (~50MB vs ~150MB) — critical for 1GB RAM VMs
  output: 'standalone',
  // File-trace the standalone bundle against this file's dir. Without this,
  // Next.js autodetects from the nearest lockfile which can miss monorepo roots.
  outputFileTracingRoot: CONFIG_DIR,
  // Strip native-binary deps from the runtime bundle. Even with
  // `images.unoptimized: true`, Next.js's file tracer walks require() graphs
  // statically and pulls sharp + @img/sharp-<platform> into .next/standalone/
  // regardless of whether they're actually invoked. Excluding them here makes
  // the resulting bundle truly arch-agnostic (pure JS) and ~30MB smaller.
  outputFileTracingExcludes: {
    '/*': [
      './node_modules/sharp/**/*',
      './node_modules/@img/**/*',
      './node_modules/@next/swc-*/*',
      './node_modules/onnxruntime-node/**/*',
      './node_modules/@huggingface/**/*',
      './node_modules/onnxruntime-common/**/*',
      './node_modules/onnxruntime-web/**/*',
      './node_modules/next/dist/compiled/@vercel/og/**/*',
      './.cache/**/*',
      './tmp/**/*',
    ],
  },
  outputFileTracingIncludes: {
    '/api/tts': [
      './scripts/pocket-tts-worker.py',
      './requirements-tts.txt',
      './public/sounds/voice/TTSReference.mp3',
    ],
  },
  // Pin workspace root so Next.js never auto-detects from a stray parent lockfile.
  // Without this, a lockfile one dir up can flip the resolved root and emit
  // standalone output in the wrong tree — breaking VPS deploys.
  turbopack: {
    root: CONFIG_DIR,
  },
  // Multi-origin deployments behind Cloudflare must emit the same build ID on every VM.
  // Otherwise HTML from one origin can reference runtime artifacts that do not exist on another.
  generateBuildId: async () => BUILD_ID,
  // Disable Next.js compression — nginx/Cloudflare handles gzip/brotli upstream,
  // avoiding double-compression CPU overhead on resource-constrained VMs.
  compress: false,
  images: {
    // No optimizer runs on the VMs (and sharp, the only native-binary runtime dep, stays out of the build). The
    // loader below picks pre-sized files for the project thumbnails; every other <Image> passes `unoptimized` and is
    // served as-is. Both widths stay in each srcset, so 1x-1.25x screens fetch the 384px thumbnails.
    loader: 'custom',
    loaderFile: './lib/imageLoader.ts',
    deviceSizes: [384, 640],
    imageSizes: [],
  },
  // Only deploy image builds set this; their deploy jobs require the same-SHA `npm run typecheck`.
  typescript: {
    ignoreBuildErrors: process.env.NEXT_EXTERNAL_TYPECHECK === "1",
  },
  // Optimize bundle
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? {
      exclude: ["error", "warn"],
    } : false,
  },
  // Enable experimental features for better performance
  experimental: {
    // Keep static App Router segments warm in the client router cache for 30m and
    // avoid redundant refetches when revisiting dynamic pages (e.g. /guestbook) within 30s.
    staleTimes: {
      dynamic: 30,
      static: 1800,
    },
    // `optimizePackageImports` rewrites `import { X } from 'pkg'` into a deep
    // path import so unused exports never land in the bundle. Next already
    // includes lucide-react by default; list the other client barrels here.
    optimizePackageImports: [
      'next-themes',
      'clsx',
      'tailwind-merge',
      'web-haptics',
    ],
  },
  // Allow LAN devices (e.g. mobile on same WiFi) to access dev server via DEV_ALLOWED_ORIGINS (comma-separated hostnames).
  ...(devAllowedOrigins.length > 0 ? { allowedDevOrigins: devAllowedOrigins } : {}),
  poweredByHeader: false,
  // The resume lives in the About page; keep old links, voice/chat navigations, and bookmarks working.
  async redirects() {
    return [{ source: '/resume', destination: '/about#resume', permanent: true }];
  },
  // Security & cache headers
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(self), geolocation=()',
          },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        ],
      },
      {
        // Static pages: Cloudflare keeps them for a day (deploys purge it), browsers revalidate. Fresh plus stale time
        // must stay under the three days that deploy.sh keeps a retired build's /_next/static files.
        // Dynamic, cookie-gated, and route-owned cacheable endpoints (llms*.txt, *.md,
        // and static asset directories) are excluded so they keep their own Cache-Control policy.
        // no-transform stops Cloudflare injecting its bot-detection and email-decode scripts
        // (main-thread cost on every load); Analytics.tsx loads the Web Analytics beacon instead.
        source: '/((?!api|admin|guestbook|matrix-notes|chat/respond|chat/suggestions|_next/static|_next/image|resources|voice|sounds|llms\\.txt|llms-full\\.txt|.*\\.md).*)',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=86400, stale-while-revalidate=86400, no-transform' },
        ],
      },
      {
        source: '/:file(manifest\\.json|favicon\\.ico|icon-192\\.png|icon-512\\.png|apple-touch-icon\\.png)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800' },
        ],
      },
      // /resources, /voice and /sounds are content-addressed: rename changed files; resume.pdf revalidates below.
      {
        source: '/resources/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/voice/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      {
        source: '/resources/resume.pdf',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'CDN-Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        // Audio samples — immutable caching + explicit byte-range advertisement.
        // In production nginx owns this (see nginx-cloudflare.conf `/sounds/`
        // block) and this Next.js header is redundant. In dev / non-nginx
        // deploys (Vercel, local `npm start`) this ensures the browser caches
        // the MP3s aggressively AND iOS Safari's <audio> playback path sees
        // `Accept-Ranges: bytes` so 206 range requests work.
        source: '/sounds/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'Accept-Ranges', value: 'bytes' },
        ],
      },
    ];
  },
};

// Bundle analysis: `npx next analyze` (Turbopack-native; the default build uses Turbopack).
export default nextConfig;

