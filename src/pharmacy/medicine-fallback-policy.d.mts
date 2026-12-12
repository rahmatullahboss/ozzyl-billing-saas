export type MedicineFallbackStatus='not_needed'|'disabled'|'available'|'searched'|'unavailable';
export function resolveMedicineFallback<T>(input:{
 localCount:number;requested:boolean;allowed:boolean;query:string;
 fetchCandidates:(query:string)=>Promise<T[]>;
}):Promise<{externalCandidates:T[];fallbackStatus:MedicineFallbackStatus}>;
