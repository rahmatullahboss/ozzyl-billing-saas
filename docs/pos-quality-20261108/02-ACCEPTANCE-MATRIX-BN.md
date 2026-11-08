# POS Quality — Wave 1 Test Matrix / Release Decision

| Scenario | Expected | Actual |
|---|---|---|
| Tracked onHand 2, first/second scan | Add | Not yet executed |
| Tracked onHand 2, third scan | Reject, show Bangla stock error, cart unchanged | Not yet executed |
| Product appears on two separate rows with totals at max | Further scan rejected | Not yet executed |
| Nontracked product multiple scan | Allowed, no false stock block | Not yet executed |
| Scanner concurrent keypresses, request guard | No duplicate unintended add | Not yet executed |
| Successful POST + failed receipt GET | No second POST; saved notice + GET retry action | Not yet executed |
| Retry GET succeeds | Print preview opens for same bill | Not yet executed |
| Unknown POST outcome | Preserve original idempotency request, not success | Not yet executed |
| Owner/Cashier + tenant permission, unchanged | No new permission gap | Not yet executed |
| Mobile 360px and desktop | CTA clearly visible; no clipped text | Not yet executed |
| Billing + due/refund reports and receipt | No regressions | Not yet executed |
| Local Fastify/PG source + restore | Exact-current SHA and encrypted copy tested | Not yet executed |
| Physical scanner & printer UAT | Signed evidence required before scale | Not yet executed |

Never change these to PASS without command, exact SHA, env and evidence. Until runtime tests/recovery gate: **NOT APPROVED FOR PRODUCTION**.
