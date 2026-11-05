# 22 — GitHub open-source reuse assessment, 2026-11-05

## Owner directive
Reuse suitable licensed public GitHub code when doing so reduces time. Do not re-fork a large POS merely because it is written in TypeScript; legal, security and integration cost counts.

## Checked sources (official repository license via GitHub CLI)
1. https://github.com/legions-developer/invoicely — MIT (confirmed with gh api). Next.js/tRPC/Drizzle/Postgres invoice application. It supplies PDF invoicing and polished UX ideas, but its authentication/reporting/payment model does not match this simple staff-scoped checkout; transplanting whole code would increase initial complexity. **No source files copied from this repo.**
2. https://github.com/shadcn-ui/ui — MIT (confirmed with gh api). Accessible UI patterns/typed React design. Suitable for later selective components; **no source files copied in M1**. License notice needed for copied source files, should that occur.
3. https://github.com/react-hook-form/react-hook-form — MIT, optional future form helper; current tiny forms work without added state abstraction.
4. https://github.com/lucide-icons/lucide — ISC-licensed icons via npm package lucide-react, installed as a managed dependency, not vendored.
5. https://github.com/fastify/fastify — MIT, server dependency used via npm.
6. https://github.com/brianc/node-postgres — MIT, node-postgres driver dependency.
7. https://github.com/facebook/react — MIT, frontend runtime dependency.
8. https://github.com/colinhacks/zod — MIT, schema validation dependency.

## Choice and compliance
The first sprint uses published, version-locked dependencies (see package-lock.json), their own embedded license metadata, and original application code. No opaque pasted source, no unlicensed GitHub snippets, no NexoPOS vendor-code copying. All future copied component source must be tracked with exact original URL, revision, SPDX, copyright notice, modifications, and license file retention.

## Why this actually saves time
Managed libraries provide tested HTTP routing, cookie handling, Argon2 hashing, input schemas, PostgreSQL client, React UI and icons. Developing billing totals, role-based permissions, tenant isolation and idempotency from scratch is smaller and safer than grafting an unrelated invoice application's architecture.

## Re-evaluation trigger
After first pilot, assess selective shadcn components or a PDF utility based on reproducible UX gap. Avoid wholesale source migrations or dependency sprawl without owner review.
