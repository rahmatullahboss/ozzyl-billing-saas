/** Read-only RI-06/G14 comparison scan contract shared by Fastify and React.
 * 1000 is a hard QA candidate ceiling, NOT a proven production capacity claim.
 * A00 must obtain PG18 EXPLAIN/BUFFERS/p95 and restored-copy RLS evidence before release.
 */
export const RI06_COMPARISON_SCAN_LIMIT=1000 as const;
export const RI06_COMPARISON_PAGE_SIZE=25 as const;
