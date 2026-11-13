/**
 * Stateless courier-provider contract for merchant-owned integrations.
 *
 * Provider adapters are reusable code only: they NEVER access PostgreSQL,
 * environment-held courier credentials, shops, invoices or global accounts.
 * The caller must load exactly one shop's encrypted credentials through a
 * tenant-scoped repository and pass them per request.
 */
export type MerchantCourierCredentials=Readonly<{apiKey:string;secretKey:string}>;
export type CourierBookingInput=Readonly<{
  bookingRef:string;name:string;phone:string;address:string;
  dueMinor:number;note:string|null;
  packageWeightKg?:number|null;packageQuantity?:number;
}>;
export type CourierBookingResult=
  | Readonly<{kind:'success';id:string;tracking:string|null}>
  | Readonly<{kind:'rejected'|'ambiguous';code:'PROVIDER_REJECTED'|'NETWORK_UNKNOWN'|'PROVIDER_RESPONSE_UNCLEAR'}>;
export type CourierLookupResult=
  | Readonly<{kind:'confirmed';status:string}>
  | Readonly<{kind:'terminal';status:string}>
  | Readonly<{kind:'unknown'}>;

export interface MerchantCourierProvider<Credentials=MerchantCourierCredentials> {
  readonly id:'STEADFAST'|'PATHAO';
  book(
    credentials:Credentials,
    request:CourierBookingInput,
    transport:typeof fetch
  ):Promise<CourierBookingResult>;
  lookupByInvoice(
    credentials:Credentials,
    bookingRef:string,
    transport:typeof fetch
  ):Promise<CourierLookupResult>;
  trackingLink(trackingCode:string|null):string|null;
}

export type MerchantPathaoCredentials=Readonly<{
  clientId:string;clientSecret:string;username:string;password:string;
  storeId:number;environment:'SANDBOX'|'PRODUCTION';
}>;
