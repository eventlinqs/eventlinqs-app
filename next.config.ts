import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";
import { withSentryConfig } from "@sentry/nextjs";
import { PERMANENT_REDIRECTS } from "./src/lib/seo/permanent-redirects";

const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === 'true' });

/**
 * The local Sentry parity sink's origin, and ONLY ever a loopback one.
 *
 * WHY THIS EXISTS, and what it is NOT. On a deployed build the browser SDK does
 * not talk to Sentry directly at all: `tunnelRoute` below makes it POST
 * same-origin to /api/monitoring, which `connect-src 'self'` already covers.
 * Driven on the preview of 8 September 2026 to be sure rather than to assume:
 *
 *   [req POST] https://<preview>/api/monitoring?o=4511144322203648&p=45111443...
 *   [res 200 ]
 *
 * That tunnel URL is built from the org and project ids the SDK parses out of a
 * REAL Sentry DSN host (`o<org>.ingest.<region>.sentry.io`). The local gate's
 * parity DSN (close-out P0.2, see PARITY_SENTRY_DSN in
 * scripts/ops/pre-push-gate.mjs) has no such host, so no tunnel URL can be
 * derived and the SDK posts straight to the DSN. That request is then a
 * connect-src violation of the report-only policy, Chrome files it as an
 * Inspector Issue, and Lighthouse's `inspector-issues` audit took best practices
 * to 0.96 on all thirteen gated URLs. It is an artefact of the synthetic DSN and
 * not a product defect, so the fix must be visible ONLY when that synthetic DSN
 * is in use.
 *
 * Hence the loopback test. A DSN pointing anywhere else - and every deployed one
 * does - adds nothing, and the production policy is byte for byte what it was.
 */
function sentryParityConnectSrc(): string {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN
  if (!dsn) return ''
  let origin: URL
  try {
    origin = new URL(dsn)
  } catch (error) {
    // A malformed DSN is the SDK's problem to report, not this policy's. Say so
    // rather than widening the policy on a value nobody could parse.
    console.warn(`[csp] NEXT_PUBLIC_SENTRY_DSN is not a URL, so no origin was added to connect-src: ${String(error)}`)
    return ''
  }
  const loopback = origin.hostname === '127.0.0.1' || origin.hostname === 'localhost' || origin.hostname === '[::1]'
  return loopback ? ` ${origin.origin}` : ''
}
const SENTRY_PARITY_CONNECT_SRC = sentryParityConnectSrc();

// Content-Security-Policy. Shipped REPORT-ONLY first so violations surface in
// the browser console without breaking anything; flip the header key to
// 'Content-Security-Policy' to enforce once the report run is clean. Sources
// are the real third parties the app loads: Stripe (checkout iframe + API),
// Plausible (cookieless analytics), Supabase (data + storage images), Mapbox
// and Google Maps (city/venue maps), Pexels/Picsum (stock imagery). Sentry is
// same-origin via the /api/monitoring tunnel, so it needs no external source.
// VERIFIED rather than assumed, on the deployed preview on 8 September 2026: the
// browser POSTs to https://<host>/api/monitoring?o=...&p=... and is answered 200.
// It is worth having driven, because the tunnel is derived from a real Sentry
// DSN host and silently does not exist for any other kind of DSN.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "img-src 'self' data: blob: https://*.supabase.co https://images.pexels.com https://picsum.photos https://maps.googleapis.com https://maps.gstatic.com",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://plausible.io https://maps.googleapis.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  // places.googleapis.com is the Places (New) RPC endpoint the venue finder's
  // AutocompleteSuggestion calls from the browser (observed 4 September 2026:
  // https://places.googleapis.com/$rpc/google.maps.places.v1.Places/AutocompletePlaces,
  // reported as a connect-src violation by this policy). Without it, the day
  // this policy is enforced the finder dies quietly on every organiser.
  // wss://*.supabase.co is the Realtime socket the door scanner opens for the
  // other doors' scans (B2, 5 September 2026): observed on the drive as
  // wss://<ref>.supabase.co/realtime/v1/websocket. Without it, the day this
  // policy is enforced every door goes quiet.
  // SENTRY_PARITY_CONNECT_SRC is empty on every deployed build and adds a
  // loopback origin only when the local gate is running with its parity DSN.
  // See the function above for the driven evidence that a deployed build tunnels
  // through 'self' and needs nothing here.
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://plausible.io https://*.upstash.io https://maps.googleapis.com https://places.googleapis.com" +
    SENTRY_PARITY_CONNECT_SRC,
  // https://www.google.com: the event page map is Google's Maps Embed API iframe (car 21, 31 October 2026).
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com https://www.instagram.com https://www.tiktok.com https://www.google.com",
  "worker-src 'self' blob:",
].join('; ')

// ENFORCED Content-Security-Policy, deliberately narrow.
//
// THE PROBLEM WITH THE POLICY ABOVE. It ships as
// Content-Security-Policy-Report-Only, which means it currently blocks NOTHING.
// It reports. A report-only CSP is a measurement instrument, not a control, and
// this one has been mistaken for a control (the header list below described it as
// "frame and referrer protection ... and the CSP above", as though it were
// enforcing). It also carries script-src 'unsafe-inline' 'unsafe-eval', so even
// once enforced it would not stop injected script.
//
// WHY NOT JUST FLIP IT. The comment above says to enforce "once the report run is
// clean", and whether it is clean is unknown. Flipping the full policy blind on a
// live platform can break payment (the Stripe iframe), maps, or analytics, and a
// broken checkout is a worse outcome than a missing header.
//
// SO: enforce only the directives that cost nothing and block real attacks. Each
// one below is already satisfied by the application, carries no allowlist to get
// wrong, and needs no nonce work:
//
//   object-src 'none'      no <object>/<embed>/<applet>, a classic injection sink
//   base-uri 'self'        an injected <base> cannot re-point every relative URL
//                          on the page at an attacker's host
//   frame-ancestors 'self' real clickjacking protection. ASVS 3.4.6 notes
//                          X-Frame-Options is obsolete and must not be relied on,
//                          so the header below is the belt and this is the braces
//   form-action 'self'     a form cannot be made to POST to another origin. That
//                          matters directly in this pass: it is the last line of
//                          defence if a form's destination is ever tampered with
//
// Crucially this policy declares NO default-src, so it does not restrain scripts,
// styles, images, fonts or connections at all. It cannot break what works today.
//
// The full policy stays in report-only alongside it, which is the standard
// migration shape: enforce what is safe now, keep measuring the rest. Removing
// 'unsafe-inline'/'unsafe-eval' needs per-response nonces and is the follow-up
// that turns this into actual XSS mitigation (ASVS 3.4.3).
const CSP_ENFORCED = [
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'",
].join('; ')

// Security response headers, applied to every route. HSTS, nosniff, frame and
// referrer protection, a tight permissions policy that still allows the
// features the app uses (Stripe payment, geolocation city detection), the
// narrow ENFORCED CSP above, and the wider policy in report-only beside it.
const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), browsing-topics=()' },
  { key: 'Content-Security-Policy', value: CSP_ENFORCED },
  { key: 'Content-Security-Policy-Report-Only', value: CSP_REPORT_ONLY },
]

const nextConfig: NextConfig = {
  // SENTRY'S RELEASE IS THE BUILD'S OWN COMMIT (the PM's 15:41 item 2 of 20 November 2026: production's events read
  // release=local, so no error could be tied to a commit). Fixed into the bundle at build time, where Vercel gives the
  // build its commit ("Next.js will replace process.env.customKey with my-value at build time": the installed docs,
  // 01-next-config-js/env.md); every Sentry.init reads it first. A commit SHA is public: the repository is.
  env: { SENTRY_RELEASE: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '' },
  trailingSlash: false,
  // Render page metadata (<title>, <meta name="description">, etc.) in the
  // initial <head> for EVERY user agent, opting out of Next's streaming-
  // metadata optimisation. By default Next streams metadata into the body for
  // "browser" UAs (hoisted to <head> client-side) and only blocks it in <head>
  // for UAs in its built-in crawler list. Lighthouse 13's mobile UA is a pure
  // "moto g power" device string with no "Chrome-Lighthouse" token, so it was
  // treated as a browser: the meta description streamed into the body and
  // Lighthouse's head-only meta-description audit scored SEO 0.92 on event
  // detail. Any crawler/preview tool not on Next's list would be hidden the same
  // way. `htmlLimitedBots: '.'` matches every UA, so metadata is always
  // head-blocking - SEO-safe for all crawlers, not just the ones Next ships.
  // This affects metadata placement ONLY; body/Suspense streaming (the /events
  // grid + event-detail loading skeletons) is governed by Next's separate
  // built-in bot regex and is unchanged.
  htmlLimitedBots: /./,
  // KEEP THE CARD RASTERISER OUT OF THE BUNDLER.
  //
  // src/lib/broadcast/card-raster.ts loads the resvg WebAssembly binary at RUN
  // time on purpose:
  //
  //     const wasmPath = require_.resolve('@resvg/resvg-wasm/index_bg.wasm')
  //     await initWasm(await readFile(wasmPath))
  //
  // Turbopack reads that static specifier, decides the .wasm is a module it
  // should bundle, and emits a wasm-bindgen loader that imports the glue
  // namespace `wbg`. Nothing provides `wbg`, so the production build dies:
  //
  //     ./node_modules/@resvg/resvg-wasm/index_bg.wasm_.loader.mjs:1:1
  //     Module not found: Can't resolve 'wbg'
  //
  // reached through both entry points that rasterise:
  //     app/api/organiser/events/[id]/card/[format]/route.ts   (the 18 cards)
  //     app/admin/(authed)/health/page.tsx                     (health checks)
  //
  // Marking the package external leaves it to Node's own require at run time,
  // which is exactly what the module was written to expect. This changes NOTHING
  // about how a card is rendered; it only stops the bundler from pre-empting a
  // deliberate runtime load. Found on 2 September 2026, when the resvg swap was
  // built for the first time: it had been proved in isolation but never through
  // `next build`, so this error had never had the chance to appear.
  // ffmpeg-static (the Discovery Reel's encoder, src/lib/social/reel-video.ts) finds its binary beside its own
  // index.js at run time; bundled, that lookup points into .next and finds nothing, so it is left to Node's require.
  serverExternalPackages: ['@resvg/resvg-wasm', 'ffmpeg-static'],
  // Preview-density fixture. The homepage reads the 55-event catalogue fixture
  // (src/lib/dev/home-seed-fixture.json) at runtime via fs when
  // HOMEPAGE_SEED_FIXTURE=1. Trace it into the homepage serverless bundle so
  // PREVIEW deployments - where the prebuild step regenerates it - can read it
  // at runtime. On normal/production builds the file is absent and this is a
  // no-op; the flag is never honoured in production (VERCEL_ENV guard in
  // loadHomeUpcoming + the prebuild abort).
  outputFileTracingIncludes: {
    '/': ['./src/lib/dev/home-seed-fixture.json'],
    // The event-detail data path is fixture-aware under HOMEPAGE_SEED_FIXTURE=1
    // (one source of truth with the homepage), so its lambda needs the fixture
    // file too or a fixture card would 404 on the Preview. No-op when the file
    // is absent (normal/production builds).
    // Next matches these keys with picomatch and `contains: true`, so this key
    // also covers /events/[slug]/opengraph-image, which renders the per-event
    // share card through the resvg rasteriser and therefore needs the binary and
    // the brand fonts. Both are listed here rather than under a second key.
    '/events/[slug]': [
      './src/lib/dev/home-seed-fixture.json',
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The social cards draw brand type. satori is handed real font buffers
    // read from disk at render time, so the TTFs have to be traced into the
    // card lambda or every card would silently fall back to a system face.
    // WI2 Part 2: the city guide's week as an Instagram story or square, through
    // the same rasteriser, so it needs the brand fonts and the binary too.
    '/free/[city]/this-week/card/[format]': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/organiser/events/[id]/card/[format]': [
      './src/assets/fonts/*.ttf',
      // The resvg WebAssembly binary is read from disk at run time by
      // src/lib/broadcast/card-raster.ts (it is data, not a module, for the
      // reasons written out at length there). Nothing imports it, so nothing
      // traces it, so without this line the lambda ships without the one file
      // the rasteriser cannot work without.
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The public composer serves the same three formats from an anonymous
    // draft and rasterises through the identical path, so it needs the binary
    // just as much. It was the route that proved this: all eighteen of its
    // cards answered HTTP 500 until the lookup was fixed.
    // Item 11, the social engine: one planned post's card through the same
    // rasteriser, for staff (src/app/admin/(authed)/social/card/[postId]).
    '/admin/social/card/[postId]': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The weekly campaign's slides (the release checklist, sections B and C), through the same rasteriser, for staff
    // (src/app/admin/(authed)/social/piece/[pieceId]/[n]).
    // The Discovery Reel as one MP4 (the register's row C5, src/app/admin/(authed)/social/piece/[pieceId]/reel): its
    // frames through the same rasteriser, then the ffmpeg binary ffmpeg-static installed for the build's platform. The
    // binary is data nothing imports, so it is named here or the lambda ships without it.
    '/admin/social/piece/[pieceId]/reel': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
      './node_modules/ffmpeg-static/ffmpeg*',
    ],
    '/admin/social/piece/[pieceId]/[n]': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The page itself, the image sweep and scheduled publishing reach the same rasteriser through the store, whose
    // pre-approval check (visualFaults, src/lib/broadcast/campaign-slides) lays out a piece's slides; card-raster-traced
    // named all three.
    '/admin/social': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/cron/social-image-sweep': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/cron/social-publish': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The outreach run drafts the week's organiser spotlight through the social store's planner (planPost), which
    // reaches the card rasteriser (12 November 2026), so it is pinned as every route that reaches it is.
    '/api/cron/outreach-run': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // An organiser's photo page registers each image through the social store's one writer, which reaches the
    // card rasteriser (media permissions, 12 November 2026).
    '/photos/[contact]/[proof]': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // An organiser's self-listing runs inside the form's own action, and its photo's rights row is written through the
    // social store, the one writer, which reaches the rasteriser (card-raster-traced, 8 November 2026).
    '/submit-event': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // Publish now on /admin/submissions (15 November 2026) runs the same self-listing path, through the same social store.
    '/admin/submissions': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // An approved partner kit's slide at its public address (window 6's message 7), the same renderer as the admin's.
    '/kit/[pieceId]/[n]': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/launch/[code]/card/[format]': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The admin health page runs the card raster check end to end, which is the
    // second entry point into the same module. The probe draws with the brand
    // fonts too (a probe with no font could never go green, see checks.ts), so
    // the fonts are pinned beside the binary.
    // The admin events console and its event page reach the rasteriser since
    // close-out C13 (6 September 2026): the shared delete core imports the
    // storage sweep from src/lib/upload.ts, which hosts the cover composer's
    // server action, and that module reaches card-raster.ts. Next matches
    // these keys with picomatch and contains: true, so '/admin/events' covers
    // /admin/events and /admin/events/[id] alike. card-raster-traced fails the
    // build without this pin.
    '/admin/events': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/admin/health': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The founder dashboard under /admin/today runs the same platform health checks, card render included
    // (src/lib/admin/founder-dashboard.ts, the master mandate of 29 October 2026, section 14).
    '/admin/today': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // Decisions and Plan and tasks read Today's queue, and Figures the founder dashboard, each reaching the rasteriser as
    // Today did before its long sections moved to them (EL ADMIN, 6 December 2026); card-raster-traced named all three.
    '/admin/decisions': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/admin/plan': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/admin/figures': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // /admin/automation reads Today's queue for its 'Needs you today' (the PM's 05:37 of 16 November 2026, fix 2: one
    // unit on both pages), and that queue reaches the rasteriser as Today's does; card-raster-traced named it.
    '/admin/automation': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // The campaign eligibility read (src/lib/campaigns/eligibility-read.ts) imports the social store and the venue
    // media module, and the import graph from there reaches card-raster.ts; card-raster-traced named it on
    // 31 October 2026 and fails the build without this pin.
    '/admin/eligibility': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    /*
     * WHAT THESE PINS ARE, measured on 6 September 2026 (close-out C3) rather
     * than believed. The comment above says that without the pin "the lambda
     * ships without the one file the rasteriser cannot work without". The build
     * output says otherwise: every route that reaches the rasteriser already
     * lists the binary and all four fonts in its .nft.json with no pin at all,
     * and the cover composer produced a cover inside a Vercel preview lambda of
     * a tree that pinned nothing for its page. Next's tracer follows the resvg
     * glue's own `new URL('index_bg.wasm', ...)` and the font loader's
     * readFile(join(process.cwd(), ...)) as a directory wildcard. So the pins
     * are not what puts the files there today.
     *
     * They are kept, and kept COMPLETE, because they are the one guarantee this
     * repository holds in its own hands: both tracer heuristics belong to
     * @vercel/nft and to the package's glue and can change in an upgrade with
     * nothing here going red. scripts/guards/card-raster-traced.mjs derives
     * every route that reaches the rasteriser from the import graph, requires
     * a pin for each (prebuild), and after every build reads the trace Next
     * actually wrote for each and fails if the binary or a font is not in it
     * (postbuild). That second check is the proof; these entries are the
     * promise it is checked against.
     *
     * THE ROUTES BELOW were found by the guard, not by memory, which had three
     * of the eight. The cover composer ("Make a cover", Law 6's typographic
     * cover) is a server action in src/lib/upload.ts that reaches
     * renderSocialCard through a dynamic import; a 'use server' module is
     * bundled into every route that imports it, so the composer runs in the
     * wizard pages' lambdas (create, edit) and in the events list page's,
     * whose actions import the same module. Next matches these keys with
     * picomatch and `contains: true` (next/dist/build/collect-build-traces.js),
     * so the one key below applies to every route whose path contains it,
     * which is those three and their siblings. The two health crons run the
     * same image_pipeline probe the admin page runs, satori and resvg end to end.
     */
    '/dashboard/events': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/cron/health-heartbeat': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/cron/health-sentinel': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    // WI2: the daily listings run composes each new occurrence's typographic
    // cover (ruling B of 23 October 2026, Law 6) through the same rasteriser.
    '/api/cron/listing-occurrences': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    /*
     * THE METADATA IMAGES, added 6 September 2026 (close-out C3) when every one
     * of them moved off next/og and onto this repository's own rasteriser.
     *
     * They moved because the per-event share card, driven on a local production
     * server, did not render badly, it DROPPED THE CONNECTION: code 000, zero
     * bytes, "failed to pipe response" with sharp refusing satori's SVG
     * underneath it. That is the same fault that cost eighteen Launch Kit
     * artefacts on 29 August, surviving in the routes nobody had driven. The
     * account is in src/lib/broadcast/og-response.ts and the rule is now a
     * build guard, scripts/guards/og-single-rasteriser.mjs.
     *
     * Four of these are prerendered by the build and served as files, so they
     * never read the binary at run time. They are pinned anyway: the pin follows
     * the IMPORT GRAPH, not today's rendering mode, because a route that gains a
     * dynamic segment tomorrow must not also silently lose its binary. The two
     * that genuinely render per request are the event card and the artist card.
     *
     * Next matches these keys with picomatch and `contains: true`, so
     * '/events/[slug]' below already covers /events/[slug]/opengraph-image and
     * needs no separate key; it is the key that carries the home-seed fixture.
     */
    '/opengraph-image': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/twitter-image': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/icon': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/apple-icon': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
    '/api/og/event': [
      './src/assets/fonts/*.ttf',
      './node_modules/@resvg/resvg-wasm/index_bg.wasm',
    ],
  },
  async redirects() {
    // THE TABLE ITSELF MOVED to src/lib/seo/permanent-redirects.ts, unchanged,
    // and this reads it. It used to live here and only here, which meant
    // src/app/sitemap.ts could not see it and published six /categories/* URLs
    // that this very table 308s away. A sitemap entry that redirects is exactly
    // what Google's build-a-sitemap page tells you not to publish. One copy of
    // the fact, read by the config, the sitemap and the guard.
    return [
      ...PERMANENT_REDIRECTS,
      // /events?city=<city> goes to the city's guide in the page itself (src/lib/seo/query-redirects.ts,
      // guideForEventsQuery, called by src/app/events/page.tsx): no route here carries a condition, since Vercel refuses a
      // route with more than 16 (21 November 2026) and its edge matches a query value in any case where next start does not.
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          /*
           * INDEXABLE ON PRODUCTION ONLY.
           *
           * This was a flat `index, follow` on every deployment, and it was
           * OVERRIDING a Vercel default rather than filling a gap. Vercel adds
           * `X-Robots-Tag: noindex` to preview deployments itself
           * (https://vercel.com/kb/guide/are-vercel-preview-deployment-indexed-by-search-engines,
           * fetched 15 August 2026: "Vercel automatically adds a noindex header
           * to preview deployments"), and a framework-level header replaces it.
           *
           * Measured on 15 August 2026, the branch preview answered
           * `x-robots-tag: index, follow`, served a `robots.txt` with `Allow: /`,
           * and published a sitemap of 932 URLs on the preview host. That is a
           * near-complete second copy of the catalogue, on a different hostname,
           * openly inviting Googlebot, on a platform whose growth plan names SEO
           * as one of its two compounding engines. It is recorded as a pre-launch
           * blocker in docs/PRE-LAUNCH-HARDENING.md, flagged 15 May 2026 and
           * still open three months later.
           *
           * `VERCEL_ENV` is documented as available at BUILD time with the values
           * production, preview or development
           * (https://vercel.com/docs/environment-variables/system-environment-variables,
           * fetched 15 August 2026), and `headers()` is evaluated at build, so
           * each deployment bakes in the answer for the environment it belongs to.
           *
           * IT FAILS OPEN TO TODAY'S BEHAVIOUR ON PURPOSE. When `VERCEL_ENV` is
           * absent, which is every local build and every CI build, the value stays
           * `index, follow`. That keeps the Lighthouse SEO `is-crawlable` audit
           * green on localhost, where the gate actually runs, so closing an SEO
           * hole cannot open a gate failure somewhere else.
           *
           * THIS IS HALF THE FIX. It stops previews being INDEXED. It does not
           * stop them being READ: the deployment still answers 200 to anyone with
           * the URL. Access control is Vercel Deployment Protection, which is a
           * dashboard action and remains the founder's, exactly as
           * docs/PRE-LAUNCH-HARDENING.md sets out.
           */
          {
            key: 'X-Robots-Tag',
            value:
              process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production'
                ? 'noindex, nofollow'
                : 'index, follow',
          },
          ...SECURITY_HEADERS,
        ],
      },
      /*
       * THE ROUTES THAT ARE NEVER INDEXED SAY SO AGAIN, AFTER THE RULE ABOVE. Each sets X-Robots-Tag itself, and the
       * rule above replaced it: "If two headers match the same path and set the same header key, the last header key
       * will override the first" (Next 16.3.0, node_modules/next/dist/docs/01-app/03-api-reference/05-config/
       * 01-next-config-js/headers.md). Found driving /kit on a build, 29 October 2026, where the route said
       * 'noindex, nofollow' and the response read 'index, follow'. An image has no other signal. Held by
       * tests/unit/seo/route-noindex-survives-config-headers.test.ts, which reads every route that says noindex.
       */
      { source: '/kit/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noimageindex' }] },
      { source: '/api/launch/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noimageindex' }] },
      { source: '/go/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/ig', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/api/venues/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      { source: '/out/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      // An edition's web copy (View in browser, train AT): the same edition every subscriber of the city receives, never indexed.
      { source: '/newsletter/:edition/:city/:date', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
      // Edge-cache the discovery surfaces so a crawler burst (e.g. Facebook
      // scraping Open Graph tags) is served from Vercel's CDN instead of
      // re-rendering against the database on every hit. CDN-Cache-Control only
      // affects Vercel's edge cache, NOT the browser Cache-Control, so it does
      // not fight Next's per-page no-store.
      //
      // THIS COMMENT USED TO END "Both routes are anonymous (no cookies in the
      // render path), so a shared cached response is safe", AND THAT WAS FALSE
      // FOR /events (close-out C8, 18 September 2026). It rendered the ordinary
      // `<SiteHeader />`, which reads the session cookie and renders the signed-in
      // visitor's initials and display name, and `deriveAccountUser` falls back to
      // the LOCAL PART OF THEIR EMAIL when the profile carries no name. That
      // response carried `CDN-Cache-Control: public, s-maxage=60` with no
      // exclusion, so one signed-in visitor's identity was storable at the edge
      // and servable to every other visitor for up to 60 seconds, 300 more while
      // stale. Driven against this build before the fix: /events returned the
      // public header for a request carrying `el-signed-in=1`, while
      // /events/:slug, which has the exclusion, withheld it.
      //
      // BOTH HALVES ARE NEEDED AND NEITHER IS SUFFICIENT.
      //   `missing` stops a signed-in render from ever being STORED.
      //   `staticSafe` stops a per-viewer render from EXISTING on a route whose
      //   responses are shared, which matters because the edge looks a URL up
      //   before any function runs and cookies are not part of its key
      //   (src/lib/auth/signed-in-marker.ts, measured on the C13 preview), so a
      //   signed-in visitor can still be SERVED an anonymous cached copy. With
      //   staticSafe that copy is byte-identical to their own render.
      // scripts/guards/edge-cache-is-viewer-independent.mjs holds both.
      {
        // /events is dynamic (reads searchParams), so without this it is
        // never edge-cached. s-maxage 60s with 5-minute stale-while-revalidate
        // matches the page's `revalidate = 60`. Query strings are part of the
        // Vercel cache key for a function response, so /events?category=music
        // and /events are separate entries
        // (https://vercel.com/docs/caching/cdn-cache/purge, "The request URL
        // (query strings are ignored for static files)", fetched 2026-09-18).
        source: '/events',
        missing: [{ type: 'cookie', key: 'el-signed-in' }],
        headers: [
          { key: 'CDN-Cache-Control', value: 'public, s-maxage=60, stale-while-revalidate=300' },
        ],
      },
      {
        // Event detail is ISR (revalidate 300) and already edge-cached on
        // Vercel; this makes the edge policy explicit and serves stale for up
        // to a day while revalidating.
        //
        // ANONYMOUS REQUESTS ONLY (close-out C13, 6 September 2026). An archived
        // event answers 404 to a stranger and the page to a ticket holder on the
        // same URL, so a signed-in viewer's response must never be shared at the
        // edge. The proxy setting Vercel-CDN-Cache-Control on the response did
        // not reach the cache decision (measured on the PR preview: HIT, age 20),
        // but a header rule's own condition is evaluated before any function
        // runs: "all missing items must not match for the header to be applied"
        // (node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md).
        // The session middleware sets el-signed-in on every response with a
        // user (src/lib/auth/signed-in-marker.ts), so a request that carries it
        // gets the page's own private, no-store and the edge never keeps it.
        source: '/events/:slug',
        missing: [{ type: 'cookie', key: 'el-signed-in' }],
        headers: [
          { key: 'CDN-Cache-Control', value: 'public, s-maxage=300, stale-while-revalidate=86400' },
        ],
      },
      {
        // THE 22 CITY BROWSE PAGES WERE REBUILT FROM THE DATABASE ON EVERY
        // SINGLE VISIT (close-out C8B.3, 18 September 2026). Measured against
        // production before this rule existed, 8 warm samples per route:
        //
        //   /events                   HIT  x8   warm 185 ms   origin 301 ms
        //   /events/browse/melbourne  MISS x8   warm 276 ms   origin 309 ms
        //   /events/browse/sydney     MISS x8   warm 276 ms   origin 269 ms
        //   /events/browse/brisbane   MISS x8   warm 272 ms   origin 286 ms
        //
        // Not a cold cache: MISS on every warm sample, and the warm and
        // cache-busted medians on the three browse pages are the same number to
        // within the noise (+33, -7, +14 ms) because with nothing stored a warm
        // request IS an origin render. The sibling that does have this rule
        // saves 116 ms of first byte per request, and C8B.1's cost table found
        // first byte to be the largest phase of the paint.
        // scripts/perf/edge-cache-saving.mjs re-runs that table.
        //
        // WHY THIS ROUTE AND NOT THE OTHER 28. It is the only indexable family
        // that already renders `<SiteHeader staticSafe />`, so sharing it
        // changes what NOBODY sees. The homepage, the city, community and
        // category pages render the per-viewer header through PageShell, and
        // caching those would take a signed-in visitor's avatar off 464 pages.
        // That is a product decision and it is in REVIEW-QUEUE-C.md with three
        // costed options, not something this rule quietly presumes.
        //
        // s-maxage EQUALS the page's own `export const revalidate = 120`, and
        // scripts/guards/edge-cache-is-viewer-independent.mjs clause 7 now
        // fails the build if any rule here drifts from its page's number. The
        // two values answer the same question - how stale may this page be -
        // and until that clause existed the answer was written twice with
        // nothing comparing them.
        //
        // stale-while-revalidate is 300 rather than the 86400 used by
        // /events/:slug, DELIBERATELY. This route is `conditional` in the
        // indexing policy: its robots meta flips between noindex and index with
        // the city's own event count. A day-long stale window could hand a
        // crawler a noindex copy for a day after the city crossed the
        // threshold, which is the exact defect SEO3 was opened to fix. 300
        // bounds the staleness at seven minutes and costs nothing measurable,
        // because the 120-second fresh window already serves the traffic.
        source: '/events/browse/:city',
        missing: [{ type: 'cookie', key: 'el-signed-in' }],
        headers: [
          { key: 'CDN-Cache-Control', value: 'public, s-maxage=120, stale-while-revalidate=300' },
        ],
      },
    ]
  },
  async rewrites() {
    // Batch 10 Track 2 - Vercel rewrites for branded storage URLs.
    // /cdn/* proxies to Supabase storage so users see eventlinqs.com URLs.
    // Parity vs Eventbrite img.evbuc.com, Ticketmaster s1.ticketm.net, DICE dice-media.imgix.net.
    // THE ERROR HAS TO NAME THE VARIABLE, not the rewrite.
    //
    // Unguarded, this template produced
    // `destination: "undefined/storage/v1/object/public/:path*"` and Next
    // rejected it with `Error: Invalid rewrite found`. That message is true and
    // useless: it points at a rewrite the reader did not write, one minute after
    // a prebuild guard said the missing variable was "not blocking". Two
    // separate people would go and read next.config.ts before either looked at
    // the environment.
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (!supabaseUrl) {
      throw new Error(
        'NEXT_PUBLIC_SUPABASE_URL is not set, so the /cdn rewrite has no destination. ' +
          'This stops the build. Load the environment first: the TEST values live in .env.test, ' +
          'and every deployed scope has it set in Vercel. ' +
          '(Next would otherwise report this as "Invalid rewrite found", which names the rewrite ' +
          'rather than the missing variable.)',
      )
    }

    return [
      {
        source: '/cdn/:path*',
        destination: `${supabaseUrl}/storage/v1/object/public/:path*`,
      },
    ]
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
    // ── Build stability against the live Supabase pool ──
    // Static generation runs page data fetchers against the live Sydney
    // Supabase pool at build time. On Vercel's 30-core builders Next spawned
    // ~29 export workers x 8 concurrent pages each (~230 concurrent
    // prerenders), which exhausted the connection pool (PGRST003) and
    // produced statement timeouts that killed the build (notably
    // /events/[slug] after its retries). Local builds pass only because they
    // run far fewer workers at higher latency.
    //
    // Cap to <=8 workers (cpus) x 4 pages/worker (staticGenerationMaxConcurrency)
    // = <=32 concurrent renders, and let Next retry a flaky page a few times
    // (staticGenerationRetryCount) before failing the build. This is the
    // first of three defences; the others are bounded retry/backoff in the
    // build-time fetchers and a head/long-tail prerender split that moves the
    // bulk of dynamic DB-backed routes to on-demand ISR (see each route's
    // generateStaticParams). cpus also throttles compile parallelism, an
    // acceptable build-time cost for deploy reliability.
    cpus: 8,
    staticGenerationMaxConcurrency: 4,
    staticGenerationRetryCount: 3,
    // Tree-shake barrel imports per Next.js docs. Without this, importing
    // `{ Home } from 'lucide-react'` drags the full icon barrel into the
    // shared chunk on every route. Phase 1B Pre-Task 3 iter-2 measured
    // ~75 kB unused JS in shared chunks across all five page types;
    // lucide-react was the dominant offender (23 import sites).
    //
    // The @sentry/* entries were added 2026-08-05. @sentry/nextjs's browser
    // entry is `export * from '@sentry/react'`, chaining to @sentry/browser and
    // then @sentry/core, and @sentry/core carries integrations this platform
    // never runs in a browser (Supabase, GraphQL, OpenAI, Anthropic, LangGraph,
    // Statsig, Unleash). All four packages declare sideEffects:false with real
    // ESM entries, so the chain is shakeable in principle. Whether it actually
    // shakes under Turbopack is MEASURED, never assumed: the numbers and the
    // verdict are in docs/roast/sentry-client-surface-2026-08-05.md.
    optimizePackageImports: [
      'lucide-react',
      '@tanstack/react-query',
      '@supabase/ssr',
      '@supabase/supabase-js',
      '@sentry/nextjs',
      '@sentry/react',
      '@sentry/browser',
      '@sentry/core',
    ],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    /*
     * THE CANDIDATE LIST IS A DOCUMENT-SIZE DECISION, NOT ONLY AN IMAGE ONE.
     *
     * Measured on the homepage, 3 September 2026, warmed, mobile:
     *   1,023,683 chars of HTML, 113 <img>, 1,677 /_next/image URLs
     *   348,045 of those chars are the srcset URLs themselves: 34% of the page
     *
     * Every width in these two lists is emitted into the srcset of every image
     * that can use it, and each URL costs about 208 characters because it
     * carries a percent-encoded absolute storage URL. So a width nobody selects
     * is not free: it is paid 113 times in the document, on a throttled mobile
     * CPU that has to parse all of it before the hero can win LCP.
     *
     * WHAT WAS REMOVED AND WHY EACH ONE IS SAFE:
     *   375   below every real mobile selection. A 412px viewport at DPR 1.75
     *         needs 721px and picks 750; the smallest device that reaches this
     *         entry would have to be under 375 CSS px at DPR 1.
     *   1200  sits between 1080 and 1920 with no layout breakpoint on it.
     *   2048  sits beside 1920 and serves the same class of display.
     *   48,96 no component requests a fixed size in that band. The measured
     *         fixed sizes in use are 16, 32, 192, 256, 288, 320 and 512.
     *
     * WHAT WAS DELIBERATELY KEPT:
     *   640, 750, 828  the mobile LCP band. Dropping 750 would push a 412px
     *                  phone up to 828 and make the LCP image BIGGER, which is
     *                  the opposite of the intent. Verified: the hero is served
     *                  at w=750 as a 33 KB AVIF.
     *   3840           the full-bleed hero on a 2x desktop still needs it.
     *
     * ------------------------------------------------------------------------
     * 16 REMOVED, 19 September 2026 (close-out C8 EXECUTION METHOD, C8B.3).
     * ------------------------------------------------------------------------
     *
     * The list above says the fixed sizes in use are "16, 32, 192, 256, 288,
     * 320 and 512". That sentence stopped being true on 18 September, when the
     * `sizes` rework replaced three shared hints with twenty-two derived ones,
     * and nothing could notice: a width list is a CLAIM about the slots the
     * platform renders, and the slots live in three other files.
     *
     * THE SMALLEST SLOT ON THIS PLATFORM IS 24 CSS PIXELS (the `xs` avatar,
     * MEDIA_SIZES.avatarXs). A browser picks the smallest candidate that is at
     * least the slot times the device pixel ratio, so the smallest width any
     * image here can ever select is the first rung at or above 24, which is 32.
     * Nothing can select 16 at any device pixel ratio, and a viewport-relative
     * hint cannot even EMIT it: next/image filters those to widths at or above
     * deviceSizes[0] times the smallest vw ratio, and the smallest ratio
     * declared in MEDIA_SIZES is 21vw, which is 134 pixels.
     *
     * MEASURED, not reasoned: it was being emitted 142 times across the fifteen
     * pinned gate routes, once in every candidate list of every fixed-width
     * image, at about 230 bytes each.
     *   C:\dev\EVIDENCE\C8B3-CANDIDATES\before.json
     *
     * Next.js removed 16 from its OWN default for this exact reason: "very few
     * projects ever serve 16 pixels width images ... Removing this setting
     * reduces the size of the srcset attribute shipped to the browser"
     * (node_modules/next/dist/docs/01-app/02-guides/upgrading/version-16.md,
     * "`imageSizes` Default (Breaking change)", Next 16.3.0). Carrying it was a
     * default this repository had opted back into without a reason that still
     * held.
     *
     * HELD BY A GATE so the claim cannot go stale again:
     * scripts/guards/candidate-ladder-has-no-dead-rung.mjs derives the slots
     * from rhythm.ts and sizes.ts on every build and fails when a rung is
     * unreachable, or when a slot has outgrown the top of the ladder.
     */
    deviceSizes: [640, 750, 828, 1080, 1920, 3840],
    imageSizes: [32, 64, 128, 256, 384],
    // Constrain quality to brand tiers. Mirrors MEDIA_QUALITY in
    // src/components/media/quality.ts. A forgotten quality={100} on a
    // feature component will now be rejected at build time rather than
    // shipping an ungated 100% asset to production.
    qualities: [70, 75, 80, 85],
    // 1 year edge cache for optimised image variants. The variant URL is
    // deterministic (src + w + q) and busts automatically when the source
    // file changes, so a long TTL is safe and dramatically improves repeat
    // LCP fetch time (post-warmup hits the CDN cache instead of going
    // through the optimiser's transcoding step).
    minimumCacheTTL: 31536000,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'gndnldyfudbytbboxesk.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      // TEST/staging Supabase project. The preview deployment is pointed at the
      // TEST project (vkapkibzokmfaxqogypq) via the *_PREVIEW env vars, so
      // organiser media uploaded on the preview is served from this host and
      // must be allowlisted or next/image rejects it (the cover would 404).
      {
        protocol: 'https',
        hostname: 'vkapkibzokmfaxqogypq.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      // Batch 10 branded storage domain. Listed here so next/image accepts
      // the branded host the moment the NEXT_PUBLIC_STORAGE_DOMAIN env var
      // flips to `images.eventlinqs.com` and DNS + Supabase custom-domain
      // settings are in place.
      {
        protocol: 'https',
        hostname: 'images.eventlinqs.com',
      },
      // Approved venue photographs (venue_images, 20261030171501): every harvested one is a Wikimedia Commons file.
      // Commons files only, never another Wikimedia path. Mirrored in src/components/media/safe-image-src.ts.
      {
        protocol: 'https',
        hostname: 'upload.wikimedia.org',
        pathname: '/wikipedia/commons/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
      },
      {
        protocol: 'https',
        hostname: 'images.pexels.com',
      },
    ],
  },
};

// Sentry build options. Source map upload requires SENTRY_AUTH_TOKEN; when the
// token is absent the plugin skips upload silently (build still succeeds). The
// runtime SDK still captures events on every deploy via NEXT_PUBLIC_SENTRY_DSN.
//
// RENAMED from sentryWebpackPluginOptions. This project builds with TURBOPACK
// (Next 16 default; the deployed chunks are named turbopack-*.js), and
// @sentry/nextjs types the `webpack` key as "Options related to webpack builds,
// has no effect if you are using Turbopack." The old name asserted a bundler
// this project has not used for some time.
const sentryBuildOptions = {
  org: process.env.SENTRY_ORG || "eventlinqs",
  project: process.env.SENTRY_PROJECT || "javascript-nextjs",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Keep CI build logs clean; emit verbose info on local builds.
  silent: !!process.env.CI,
  widenClientFileUpload: true,
  hideSourceMaps: true,
  // Route Sentry ingest through /api/monitoring so ad-blockers that
  // drop requests to sentry.io still let events through. Vercel
  // handles the rewrite automatically.
  tunnelRoute: "/api/monitoring",
  // BUNDLER-AGNOSTIC size options. These are the ones that actually fire on a
  // Turbopack build. excludeDebugStatements defines __SENTRY_DEBUG__ false at
  // build time so the SDK's own logger statements drop out. Measured before
  // this landed: __SENTRY_DEBUG__ appeared 14 times and "Sentry Logger" 3 times
  // in the shipped client chunk, because the webpack-only equivalent below was
  // inert. It disables the SDK's `debug` option, which this project never sets.
  //
  // Deliberately NOT enabled, each for a stated reason, so nobody turns them on
  // assuming they are free:
  //   excludeTracing         - tracesSampleRate is 0.1, tracing is in use.
  //   excludeReplayShadowDom - on-error Session Replay is in use and these
  //   excludeReplayIframe      each remove real recording fidelity from it.
  //   excludeReplayWorker
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
  },
  // Webpack-only options. INERT on this project: @sentry/nextjs documents this
  // key as "Options related to webpack builds, has no effect if you are using
  // Turbopack", and this project builds with Turbopack. Kept, not deleted, so a
  // future move back to webpack does not silently lose them. Nothing here is
  // load-bearing today, and automaticVercelMonitors is not firing either.
  webpack: {
    treeshake: { removeDebugLogging: true },
    automaticVercelMonitors: true,
  },
};

// Always wrap with withSentryConfig. The Sentry webpack plugin is what
// tells webpack to bundle the repo-root sentry.{client,server,edge}.config.ts
// files into the deployed functions; without the wrap, the dynamic
// `await import('./sentry.server.config')` in instrumentation.ts resolves
// to nothing on the deployed server and Sentry.init never runs at boot -
// which surfaces as sentryEnabled:false on /api/health/sentry-error even
// when every DSN env var is correctly set in the runtime environment.
//
// The earlier defensive "skip when no DSN at build time" gate (PR #41
// commit dd8157b) is removed because the original /events 500 it was
// guarding against turned out to be LCP-timing-driven, not Sentry-wrap-
// driven (PR #40 fixed it via lighthouserc gather-window timing). The
// runtime sentry.*.config.ts files each have their own `if (dsn)` guard,
// so a build with no DSN in env still produces a working binary that
// just doesn't init Sentry at boot. No need to gate the wrap.
const baseConfig = withBundleAnalyzer(nextConfig);

export default withSentryConfig(baseConfig, sentryBuildOptions);
