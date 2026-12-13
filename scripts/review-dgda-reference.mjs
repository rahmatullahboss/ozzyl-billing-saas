/** One explicit official terminology lookup for one medicine, no DB access or persistence. */
import {lookupDgdaReference} from '../src/pharmacy/dgda-reference-review.mjs';
const [code,brand]=process.argv.slice(2);
try{
 if(process.argv.length!==4||!code||!brand)throw Error('DGDA_EXACT_CODE_AND_BRAND_REQUIRED');
 console.log(JSON.stringify(await lookupDgdaReference(code,brand),null,2));
}catch(e){console.error('DGDA_REVIEW_BLOCKED',/^[A-Z0-9_]+$/.test(e.message)?e.message:'DGDA_LOOKUP_UNAVAILABLE');process.exitCode=1}
