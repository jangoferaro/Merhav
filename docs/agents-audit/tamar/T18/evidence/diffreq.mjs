import fs from "node:fs";
const [a,b,f]=process.argv.slice(2);
const norm=(t)=>t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,"<id>").replace(/\b[0-9a-f]{24}\b/g,"<hex>").replace(/in \d+ ms/g,"in <n> ms").replace(/\d+ ms\b/g,"<n> ms").replace(/dc_<id>/g,"dc_<id>");
const A=JSON.parse(fs.readFileSync(`${a}/${f}`)),B=JSON.parse(fs.readFileSync(`${b}/${f}`));
for(let i=0;i<Math.max(A.requests.length,B.requests.length);i++){
  const x=norm(JSON.stringify(A.requests[i]?.messages??"")), y=norm(JSON.stringify(B.requests[i]?.messages??""));
  if(x===y && norm(JSON.stringify(A.requests[i]?.system))===norm(JSON.stringify(B.requests[i]?.system))) continue;
  let p=0; while(p<x.length&&x[p]===y[p]) p++;
  let q=0; while(q<x.length-p&&q<y.length-p&&x[x.length-1-q]===y[y.length-1-q]) q++;
  console.log(`#${i} ${B.requests[i]?.who}/${B.requests[i]?.kind} ${B.requests[i]?.stage}\n  base: …${x.slice(Math.max(0,p-60),x.length-q).slice(0,700)}…\n  t18 : …${y.slice(Math.max(0,p-60),y.length-q).slice(0,900)}…`);
}
