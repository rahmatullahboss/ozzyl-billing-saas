/** Current combined-schema acceptance entrypoint.
 * The exact original 51-candidate test is preserved at ca4e6b41.
 * Current runtime deliberately requires candidate 52's tenant scope and
 * durable retry contract. Run the strengthened suite rather than duplicate it.
 */
await import('./a00-expiry-runtime-hardening-pg18-qa.js');
