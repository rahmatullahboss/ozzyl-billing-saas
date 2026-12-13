export type MedicinePriceInput={
 source:'HMS'|'DGDA'|'MEDEX';source_key:string;brand_name:string;generic_name:string;strength:string;
 dosage_form:string;manufacturer:string;pack_size:string|null;mrp_minor:string|null;
};
export type MedicinePriceStatus='UNKNOWN_REFERENCE'|'IDENTITY_CHANGED'|'UNCHANGED'|'NEW_REFERENCE_PRICE'|'PRICE_CHANGED';
export type MedicinePricePreviewRow={
 source:MedicinePriceInput['source'];source_key:string;identity:Omit<MedicinePriceInput,'source'|'source_key'|'mrp_minor'>;
 previous_mrp_minor:string|null;proposed_mrp_minor:string;status:MedicinePriceStatus;expected_reference_digest:string|null;
};
export type MedicinePricePreview={schema_version:1;preview_digest:string;counts:Record<MedicinePriceStatus,number>;results:MedicinePricePreviewRow[];publishable:boolean;applied:false};
export function previewMedicinePriceRefresh(currentRows:MedicinePriceInput[],proposedRows:MedicinePriceInput[]):MedicinePricePreview;
