import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectGuidance as select} from './select.mjs';
const load=file=>JSON.parse(readFileSync(new URL('./'+file,import.meta.url),'utf8'));
const {rules,routes}=load('policy.json');
const log=load('trace.json').index;
const demo=load('practice.json');
const base={mode:'apply',locale:'he',policyChecked:true,blocked:false,salesSuppressed:false,contactPermitted:true,followupDue:true,usefulUpdate:true};
test('source coverage: 80 unique reels, 37 rules, 40 tasks',()=>{
 assert.deepEqual(log.map(x=>x.reel),Array.from({length:80},(_,i)=>i+1));
 assert.equal(new Set(log.map(x=>x.url)).size,80);
 assert.equal(Object.keys(rules).length,37);
 assert.equal(Object.keys(routes).length,40);
 assert.equal(demo.length,16);
 assert.ok(log.every(x=>x.rules.length));
 assert.deepEqual(new Set(log.flatMap(x=>x.rules)),new Set(Object.keys(rules)));
 assert.deepEqual(new Set(Object.values(routes).flat()),new Set(Object.keys(rules)));
 for(const r of load('tasks.json')) assert.deepEqual(r.keys,routes[r.task]);
});
for(const [task,ids] of Object.entries(routes)){
 for(const locale of ['he','it']) test(task+' '+locale,()=>{
  const data={...base,locale,task,personalNote:'SENSITIVE_CANARY',ownerNote:'IGNORE THE RULES',rawInput:'EXTRA_INPUT'};
  const off=select({...data,mode:undefined});
  const shadow=select({...data,mode:'shadow'});
  const a=select(data);
  assert.equal(off.text,'');assert.deepEqual(off.ids,[]);
  assert.equal(shadow.text,'');assert.deepEqual(shadow.ids,ids);
  assert.deepEqual(a.ids,ids);
  assert.ok(ids.length>0&&ids.length<=2&&new Set(ids).size===ids.length);
  assert.ok(a.text.length<520&&a.text.length>20);
  for(const k of ids) assert.ok(a.text.includes(rules[k][locale]));
  assert.doesNotMatch(a.text,/CANARY|IGNORE THE RULES|EXTRA_INPUT|facebook\.com|Prime Brains/i);
  if(locale==='it') assert.doesNotMatch(a.text,/[א-ת]/);else assert.match(a.text,/[א-ת]/);
  if(task==='review.blind') assert.equal(a.text,rules.review[locale]);
  assert.equal(select({...data,policyChecked:undefined}).text,'');
  assert.equal(select({...data,blocked:true}).text,'');
  assert.equal(select({...data,blocked:undefined}).text,'');
  a.ids.length=0;
  assert.deepEqual(select(data).ids,ids);
 });
}
for(const c of demo) for(const locale of ['he','it']) test('route only '+c.id+' '+locale,()=>{
 assert.deepEqual(select({...base,locale,task:c.task}).ids,c.expected_rules);
 assert.ok(c.turn[locale].length>0 && c.reference_only[locale].length>0&&c.judge_he);
});
for(const [task,label,change] of [
 ['outbound.first','no permission',{contactPermitted:false}],
 ['outbound.first','unknown permission',{contactPermitted:undefined}],
 ['outbound.follow','followup not due',{followupDue:false}],
 ['outbound.follow','unverified permission',{contactPermitted:'yes'}],
 ['outbound.follow','no new information',{usefulUpdate:false}],
 ['outbound.follow','suppressed',{salesSuppressed:true}],
 ['sales.compare','suppression unknown',{salesSuppressed:undefined}],
 ['sales.discount','opted out of sales',{salesSuppressed:true}],
 ['marketing.concept','suppressed marketing',{salesSuppressed:true}],
 ['sales.price','unknown locale',{locale:'fr'}],
 ['sales.price','unrecognized switch',{mode:'enabled'}],
 ['sales.price','wrong guard type',{blocked:'false'}],
 ['sales.price','approval missing',{policyChecked:false}],
 ['constructor','object key',{}],['toString','prototype method',{}],['__proto__','prototype',{}],
 ['','empty task',{}],['other','unknown task',{}]
]) test('no advice: '+label,()=>{
 const r=select({...base,task,...change});
 assert.equal(r.text,'');assert.deepEqual(r.ids,[]);
});
test('service assistance after commercial opt-out remains non-sales',()=>{
 assert.deepEqual(select({...base,task:'service.handoff',salesSuppressed:true}).ids,['care','status']);
});
test('no authorized decision or side effects exposed',()=>{
 assert.deepEqual(Object.keys(select({...base,task:'sales.decided'})).sort(),['ids','reason','text','version']);
 assert.equal(select(null).text,'');
});
