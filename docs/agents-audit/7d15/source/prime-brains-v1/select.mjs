// Server-only reference. The adapter supplies trusted workflow state, never customer JSON.
// Nothing here authorizes a send, a reservation, a charge, storage or a change in permissions.
import {readFileSync} from 'node:fs';
const db = JSON.parse(readFileSync(new URL('./policy.json',import.meta.url),'utf8'));
const own=(o,k)=>typeof k==='string' && Object.hasOwn(o,k);
const preamble=Object.freeze({
  he:'הנחיות ניסוח בלבד. עובדות, בקשות מפורשות, תנאי העסק והרשאות קודמים להן. בלי לחץ, הבטחה לא מבוססת או דיווח על ביצוע שלא אומת.',
  it:'Consigli di stile. Prevalgono dati verificati, richieste esplicite, condizioni e autorizzazioni. Evita pressioni, promesse infondate e conferme senza riscontro.'
});
export function selectGuidance(input={}) {
  const empty=reason=>({version:db.version,reason,ids:[],text:''});
  if(!input || typeof input!=='object') return empty('invalid');
  const {mode,locale,task}=input;
  if(mode!=='shadow' && mode!=='apply') return empty('off');
  if(!own(preamble,locale) || !own(db.routes,task)) return empty('unmapped');
  // An empty result means normal product controls still apply. It never authorizes anything.
  if(input.policyChecked!==true || input.blocked!==false) return empty('guard');
  if(task.startsWith('outbound.') && (input.contactPermitted!==true ||
    input.followupDue!==true && task==='outbound.follow' ||
    input.usefulUpdate!==true && task==='outbound.follow')) return empty('outbound_guard');
  if((task.startsWith('sales.') || task.startsWith('outbound.') || task.startsWith('marketing.'))
     && input.salesSuppressed!==false) return empty('no_sales');
  // No preamble, brief, identity, reference or fact leaks into the blind viewer.
  const ids=db.routes[task].slice(0,2);
  if(mode==='shadow') return {version:db.version,reason:'shadow',ids,text:''};
  const parts=ids.map(id=>db.rules[id][locale]);
  if(task!=='review.blind') parts.unshift(preamble[locale]);
  return {version:db.version,reason:'advice',ids,text:parts.join('\n')};
}
