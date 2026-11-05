# Ozzyl Billing SaaS — Visual Reference Comparison (2026-11-05)

## Evidence status
- Reference 1 `https://chatgpt.com/s/m_6aec6491d1c881919a7442ce91a8b498`: HTML opens, but direct unauthenticated retrieval only shows the login shell; original embedded screenshots **not accessible/verified**.
- Reference 2 `https://chatgpt.com/s/m_6aec664416a08191bd88d4e275dda49e`: same limitation.
- Reference 3 `https://chatgpt.com/s/m_6aec665ac0008191b121b4a176feb1af`: same limitation.
- In the current conversation, generated dashboard, create-invoice, invoice list, invoice details, analytics, paper invoice and monochrome/colored invoice grids are visually visible. These are **secondary visual references**, not proof that every linked asset was inspected.

## Comparison before implementation
| Surface | Current repo baseline | Visual direction from conversation-generated examples | Planned change |
| --- | --- | --- | --- |
| Layout | Dark teal 250px sidebar, white top bar, green active nav | Light premium SaaS, clear icons, soft shadows, airy sections | Refine consistent color, spacing, buttons without altering role-hidden navigation |
| Billing | Free-text rows, saved catalog shortcuts, server-calculated grand total | Searchable items, strong amount hierarchy, compact checkout actions | Preserve fast checkout; improve focus/contrast/responsive controls |
| Reports | Existing owner-only infographics | KPI tiles, trends and compact data cards | Style existing reports, do not expose to cashier |
| Print | One style for all paper sizes | Mostly black-and-white A4/A5/thermal; optional premium blue and green | Six switchable layouts with isolated print CSS |
| Settings | Brand + paper controls; template enum scaffold only | Thumbnail gallery, full preview, default save | Add six gallery thumbnails, owner's saved default and temporary per-print override |
| Mobile | Horizontal nav, stacked forms | Readable controls and scroll-safe preview | Narrow-screen gallery and preview adaptations |

## Template design matrix
| ID | Name | Visual direction | Recommended paper |
| --- | --- | --- | --- |
| classic | Classic Receipt | monochrome dashed separators, centered brand | 58/80mm, A5 |
| minimal | Minimal Clean | sparse low-ink type, almost no borders | all |
| modern | Modern Bold | high-contrast amount block | 80mm, A5/A4 |
| ledger | Ledger Table | grid borders, dense accounting layout | A5/A4/Letter |
| blue | Executive Blue | blue header/section accents | A5/A4/Letter |
| emerald | Emerald Accent | green accent and subtle brand rule | A5/A4/Letter |

## Safety gates
Invoice renderer must receive server-derived immutable invoice lines, number, payments and totals. Owner-only existing `receipt-settings` API persists presentation preferences scoped to shop. Cashier may only change ephemeral preview state. Thermal output forces grayscale, no extra payment math or new posting APIs. React escaping + server raster-only logo policy apply.

## Outstanding visual proof
Authenticated visual capture of all three share links and final desktop/tablet/mobile comparison required before **claiming exact visual fidelity**. Browser-generated print/PDF and actual hardware sample print also require verification.
