/**
 * Physical-pack events are accounting reclassifications, never serial creators.
 * Without a per-physical-unit Carton/Box/Piece custody mapping, a serial-tracked
 * product must not be opened or repacked. G16 ACTIVE stock likewise requires
 * a location-aware allocation writer, which this legacy MUS-03 adapter lacks.
 * These checks run after the canonical product FOR UPDATE in the caller's tx.
 */
import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';

type Tx=Pick<PoolClient,'query'>;
const denied=(code:string):never=>{
  throw new HttpError(409,code,code);
};

export async function assertPhysicalPackWriterSafeTx(
  tx:Tx,shopId:string,productId:string
):Promise<void>{
  const schema=await tx.query<{
    profiles:boolean;serialUnits:boolean;authority:boolean
  }>(`SELECT
    to_regclass('public.electronics_product_profiles') IS NOT NULL AS profiles,
    to_regclass('public.electronics_serial_units') IS NOT NULL AS "serialUnits",
    to_regclass('public.g16_shop_authority') IS NOT NULL AS authority`);
  const ready=schema.rows[0];
  if(!ready)denied('PACK_SCHEMA_PROVENANCE_UNCERTAIN');

  // Never infer that missing only one serial table means no physical units.
  if(ready.profiles!==ready.serialUnits)
    denied('PACK_SERIAL_SCHEMA_INCOMPLETE');
  if(ready.authority){
    const authority=await tx.query<{mode:string}>(`
      SELECT mode FROM g16_shop_authority WHERE shop_id=$1`,[shopId]);
    if(authority.rows[0]?.mode==='ACTIVE')
      denied('PACK_G16_LOCATION_WRITER_REQUIRED');
  }
  if(ready.profiles){
    const profile=await tx.query<{serial_tracking_enabled:boolean}>(`
      SELECT serial_tracking_enabled FROM electronics_product_profiles
      WHERE shop_id=$1 AND product_id=$2`,[shopId,productId]);
    if(profile.rows[0]?.serial_tracking_enabled)
      denied('PACK_SERIAL_UNIT_MAPPING_REQUIRED');
    // Existing serials remain physical even after a tracking flag is revoked.
    const units=await tx.query<{present:boolean}>(`
      SELECT EXISTS(
        SELECT 1 FROM electronics_serial_units
        WHERE shop_id=$1 AND product_id=$2
      ) AS present`,[shopId,productId]);
    if(units.rows[0]?.present)
      denied('PACK_SERIAL_UNIT_MAPPING_REQUIRED');
  }
}
