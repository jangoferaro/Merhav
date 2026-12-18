import fs from "node:fs";
const [a,b]=process.argv.slice(2);
const norm=(t)=>t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,"<id>").replace(/\b[0-9a-f]{24}\b/g,"<hex>").replace(/in \d+ ms/g,"in <n> ms").replace(/\d+ ms\b/g,"<n> ms");
const strip=(r)=>{const o={...r};return norm(JSON.stringify({system:o.system,messages:o.messages,toolNames:o.toolNames,maxTokens:o.maxTokens,model:o.model,images:o.images,imageBytes:o.imageBytes,outputSchema:o.outputSchema}));};
for (const f of fs.readdirSync(a).filter(f=>f.endsWith(".json")&&f!=="matrix.json").sort()){
  if(!fs.existsSync(`${b}/${f}`)){console.log(f,"missing in b");continue;}
  const A=JSON.parse(fs.readFileSync(`${a}/${f}`)),B=JSON.parse(fs.readFileSync(`${b}/${f}`));
  if(!A.requests){ console.log(f, fs.readFileSync(`${a}/${f}`,"utf8")===fs.readFileSync(`${b}/${f}`,"utf8")?"tools identical":"TOOLS DIFFER"); continue;}
  let d=0; const n=Math.max(A.requests.length,B.requests.length);
  for(let i=0;i<n;i++) if(!A.requests[i]||!B.requests[i]||strip(A.requests[i])!==strip(B.requests[i])) d++;
  console.log(f, `${d}/${n} differ`);
}
