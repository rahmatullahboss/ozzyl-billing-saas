import {z} from 'zod';

export const MAX_ASSET_COST_MINOR = 1_000_000_000_000;

export const assetUuidSchema = z.string().uuid();

export const assetDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid ISO date').refine((value) => {
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)
      || year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');

export const assetCostMinorSchema = z.number().int().safe().min(0).max(MAX_ASSET_COST_MINOR);
export const assetUsefulLifeMonthsSchema = z.number().int().safe().min(1).max(1200);

export const ASSET_STATUSES = ['draft', 'active', 'disposed'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const assetRegisterSchema = z.strictObject({
  assetId: assetUuidSchema,
  shopId: assetUuidSchema,
  name: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(120),
  acquisitionDate: assetDateSchema,
  acquisitionCostMinor: assetCostMinorSchema,
  residualValueMinor: assetCostMinorSchema,
  usefulLifeMonths: assetUsefulLifeMonthsSchema,
  status: z.enum(ASSET_STATUSES),
  branchId: assetUuidSchema.nullable().optional()
}).refine((value) => value.residualValueMinor <= value.acquisitionCostMinor, {
  message: 'residualValueMinor cannot exceed acquisitionCostMinor',
  path: ['residualValueMinor']
});

export type AssetRegister = z.infer<typeof assetRegisterSchema>;
export type AssetRegisterInput = z.input<typeof assetRegisterSchema>;

export function parseAssetRegister(input: unknown): AssetRegister {
  return assetRegisterSchema.parse(input);
}

export function safeParseAssetRegister(input: unknown) {
  return assetRegisterSchema.safeParse(input);
}
