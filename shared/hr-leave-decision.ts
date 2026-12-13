/** Original leave request decision; terminal states may not be rewritten. */
export const LEAVE_DECISIONS = ['APPROVED','REJECTED','CANCELLED'] as const;
export type LeaveDecision = typeof LEAVE_DECISIONS[number];
export function planLeaveDecision(current: unknown, requested: unknown): 'APPLY'|'REPLAY'|'CONFLICT' {
  if (!LEAVE_DECISIONS.includes(requested as LeaveDecision)) return 'CONFLICT';
  if (current === 'PENDING') return 'APPLY';
  if (current === requested) return 'REPLAY';
  return 'CONFLICT';
}
