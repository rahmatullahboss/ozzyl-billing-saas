# Ozzyl Billing SaaS — Social link preview / Open Graph (2026-11-06)

## Requested behavior
When a public Ozzyl Billing SaaS URL is shared to WhatsApp, Messenger, Facebook, Telegram, or similar apps, the unfurl should show a branded thumbnail (not URL text alone) and concise Bengali title/description.

## Implementation
- `web/public/images/ozzyl-billing-social-v1.png`: 1200×630 true PNG, 311,527 bytes (under 600 KB), no credentials, tenant data or live shop data. Branded deep-teal/mint marketing card with clearly marked illustrative dashboard.
- `scripts/og-social-preview.svg`: editable vector source.
- `scripts/render-social-preview.mjs`: reproducible PNG renderer using the preinstalled Playwright Chrome browser. Regeneration checks dimensions and maximum file size.
- `web/index.html`: `og:type`, `og:locale`, `og:site_name`, `og:title`, `og:description`, canonical `og:url`, absolute HTTPS `og:image`, secure URL, MIME type, dimensions and alt; Twitter/X `summary_large_image` tags.
- HTML metadata is present in server-returned markup and needs no frontend JavaScript to run.
- `browser-tests/social-preview.spec.ts`: GET `/`, `/login`, `/signup` with social-crawler user agents; verify tags. Image GET with WhatsApp-style agent, HEAD status, Content-Type, PNG signature/dimensions and size.

## Important limitations
- Social platforms cache unfurls and control what appears. The HTML and PNG make a rich preview possible but do not force every app to show an image.
- Cloudflare public-edge bot blocking must permit unauthenticated GET of the HTML and the image. Earlier external checks from the server returned 403; retest the public URL, inspect challenge/WAF if 403 persists, and do not claim a social preview is visible when crawler access has not been confirmed.
- Public social preview applies to the SaaS brand, **not per-shop private invoices**; no sensitive data is exposed.
- No Fastify API, database schema, financial behavior, authentication, permission or print change.

## Local QA
- `node scripts/render-social-preview.mjs`: PASS, 1200×630 PNG size 311,527 bytes.
- `npx playwright test browser-tests/social-preview.spec.ts`: PASS.
- `npm run build`: PASS.
- Existing 18 Chrome E2E tests completed PASS in batches before runner's 120s aggregate cap; final subscription-notice test PASS when run separately (19 total).
- `npm test`: 18/18 PASS.
- `npm run restore:qa`: 25 metrics PASS, forced RLS.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

Release evidence (branch, commit, push, production backup, image GET) must be populated only after verification.
