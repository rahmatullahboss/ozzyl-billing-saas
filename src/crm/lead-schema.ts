import { z } from 'zod';

export const crmLeadStatusValues = ['new', 'contacted', 'qualified', 'won', 'lost'] as const;
export type CrmLeadStatus = (typeof crmLeadStatusValues)[number];

export const crmLeadStatus = z.enum(crmLeadStatusValues);

const uuid = z.string().uuid();

export const crmLeadPhone = z
  .string()
  .trim()
  .transform((raw) => raw.replace(/[\s()-]/g, ''))
  .refine((v) => /^(?:\+8801[3-9]\d{8}|01[3-9]\d{8})$/.test(v), 'Bangladesh mobile number required')
  .transform((v) => (v.startsWith('01') ? '+88' + v : v));

const isoDatetime = z
  .string()
  .trim()
  .refine((v) => {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)) return false;
    const t = Date.parse(v);
    return Number.isFinite(t);
  }, 'ISO datetime required');

export const crmLeadName = z.string().trim().min(1).max(120);
export const crmLeadSource = z.string().trim().min(1).max(60);
export const crmLeadNote = z.string().trim().min(1).max(1000);

export const crmLeadSchema = z.strictObject({
  leadId: uuid,
  shopId: uuid,
  customerId: uuid.optional(),
  name: crmLeadName,
  phone: crmLeadPhone,
  source: crmLeadSource,
  status: crmLeadStatus,
  nextFollowUpAt: isoDatetime.optional(),
  note: crmLeadNote.optional(),
});

export type CrmLead = z.infer<typeof crmLeadSchema>;

export const createCrmLeadInput = crmLeadSchema;
export type CreateCrmLeadInput = z.infer<typeof createCrmLeadInput>;

export function parseCrmLead(input: unknown): CrmLead {
  return crmLeadSchema.parse(input);
}

export function safeParseCrmLead(input: unknown) {
  return crmLeadSchema.safeParse(input);
}
