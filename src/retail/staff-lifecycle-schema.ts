import {z} from 'zod';

export const lifecycleShopParams=z.object({shopId:z.string().uuid()});
export const lifecycleStaffParams=lifecycleShopParams.extend({userId:z.string().uuid()});
export const lifecycleReason=z.object({reason:z.string().trim().min(8).max(300)}).strict();
export const lifecycleAcceptance=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();

export type StaffLifecycleStatus='ACTIVE'|'DISABLED'|'PENDING_INVITATION'|'INVITATION_REVOKED'|'PENDING_REACTIVATION';
export type StaffLifecycleRow={
  id:string;displayName:string;email:string;role:'OWNER'|'CASHIER';
  status:StaffLifecycleStatus;googleConnected:boolean;
};
export type LifecycleTransition={
  userId:string;status:StaffLifecycleStatus;replayed:boolean;
  emailSent?:boolean;requiresFreshLogin?:boolean;
};
