import {z} from 'zod';
export const CRM_LEAD_ACTIVITY_TYPES = ['NOTE','CALL','MEETING','FOLLOW_UP'] as const;
export const crmLeadActivityCreateSchema = z.strictObject({
  shopId: z.string().uuid(),
  leadId: z.string().uuid(),
  activityType: z.enum(CRM_LEAD_ACTIVITY_TYPES),
  body: z.string().trim().min(1).max(1000),
  happenedAt: z.string().trim().refine(v=>{ if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)) return false; return Number.isFinite(Date.parse(v)); }, 'ISO datetime required').optional(),
});
export type CrmLeadActivityCreate = z.infer<typeof crmLeadActivityCreateSchema>;
