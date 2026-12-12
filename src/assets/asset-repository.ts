import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {parseAssetRegister,type AssetRegister, assetDateSchema, assetCostMinorSchema, assetUsefulLifeMonthsSchema, assetUuidSchema, ASSET_STATUSES} from './asset-schema.js';
import {z} from 'zod';

type Actor={shopId:string; id:string; role:string};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }

const createInput = z.strictObject({
  shopId: assetUuidSchema,
  name: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(120),
  acquisitionDate: assetDateSchema,
  acquisitionCostMinor: assetCostMinorSchema,
  residualValueMinor: assetCostMinorSchema,
  usefulLifeMonths: assetUsefulLifeMonthsSchema,
  status: z.enum(ASSET_STATUSES),
  branchId: assetUuidSchema.nullable().optional()
}).refine((v)=>v.residualValueMinor <= v.acquisitionCostMinor, {message:'residualValueMinor cannot exceed acquisitionCostMinor', path:['residualValueMinor']});

function mapRow(r:any):AssetRegister{
  return parseAssetRegister({
    assetId:String(r.id),
    shopId:String(r.shop_id),
    name:String(r.name),
    category:String(r.category),
    acquisitionDate:String(r.acquisition_date).slice(0,10),
    acquisitionCostMinor:Number(r.acquisition_cost_minor),
    residualValueMinor:Number(r.residual_value_minor),
    usefulLifeMonths:Number(r.useful_life_months),
    status:String(r.status),
    branchId:r.branch_id==null?null:String(r.branch_id),
  });
}

export async function createAsset(actor:Actor,input:unknown):Promise<AssetRegister>{
  if(actor.role!=='OWNER') forbidden();
  const data=createInput.parse({...(input as any), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `INSERT INTO asset_register(shop_id,name,category,acquisition_date,acquisition_cost_minor,residual_value_minor,useful_life_months,status,branch_id)
       VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9)
       RETURNING id,shop_id,name,category,acquisition_date::text,acquisition_cost_minor,residual_value_minor,useful_life_months,status,branch_id`,
      [actor.shopId,data.name,data.category,data.acquisitionDate,data.acquisitionCostMinor,data.residualValueMinor,data.usefulLifeMonths,data.status,data.branchId??null]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listAssets(shopId:string):Promise<AssetRegister[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(`SELECT id,shop_id,name,category,acquisition_date::text,acquisition_cost_minor,residual_value_minor,useful_life_months,status,branch_id FROM asset_register WHERE shop_id=$1 ORDER BY acquisition_date DESC,id DESC LIMIT 500`,[shopId]);
    return q.rows.map(mapRow);
  }, {readOnly:true});
}
