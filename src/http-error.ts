/** Framework-independent HTTP domain error.
 * Repository/domain modules must not import Fastify app bootstrap.
 * Keep the same exported class identity for existing API and test callers.
 */
export class HttpError extends Error {
  constructor(public statusCode:number,public code:string,message:string){
    super(message);
    this.name='HttpError';
  }
}
