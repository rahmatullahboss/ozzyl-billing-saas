/** Shared canonical values; advisory merchant category has NO writer activation effect. */
import {z} from 'zod';

export const businessFocuses=['GENERAL','GROCERY','WHOLESALE','PHARMACY','ELECTRONICS','ONLINE','RESTAURANT','FASHION'] as const;
export type BusinessFocus=typeof businessFocuses[number];
export const businessFocusSchema=z.enum(businessFocuses);
export const businessFocusUpdateSchema=z.object({
  focus:businessFocusSchema,
  expectedVersion:z.number().int().min(0).max(2147483646)
}).strict();
