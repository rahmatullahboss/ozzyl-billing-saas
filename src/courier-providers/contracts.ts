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
}>;
export type CourierBookingResult=
  | Readonly<{kind:'success';id:string;tracking:string|null}>
  | Readonly<{kind:'rejected'|'ambiguous';code:'PROVIDER_REJECTED'|'NETWORK_UNKNOWN'|'PROVIDER_RESPONSE_UNCLEAR'}>;
export type CourierLookupResult=
  | Readonly<{kind:'confirmed';status:string}>
  | Readonly<{kind:'terminal';status:string}>
  | Readonly<{kind:'unknown'}>;

export interface MerchantCourierProvider {
  readonly id:'STEADFAST';
  book(
    credentials:MerchantCourierCredentials,
    request:CourierBookingInput,
    transport:typeof fetch
  ):Promise<CourierBookingResult>;
  lookupByInvoice(
    credentials:MerchantCourierCredentials,
    bookingRef:string,
    transport:typeof fetch
  ):Promise<CourierLookupResult>;
  trackingLink(trackingCode:string|null):string|null;
}
