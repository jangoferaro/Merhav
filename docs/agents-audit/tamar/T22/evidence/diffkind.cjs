const fs=require("fs");const [a,b]=process.argv.slice(2);
const norm = (t) => t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>").replace(/\b[0-9a-f]{16,40}\b/g, "<hex>").replace(/\b(pr|job|aj|p|m|dc|req)_[A-Za-z0-9-]{6,}/g, "$1_<id>").replace(/in \d+ ms/g, "in <n> ms").replace(/\d+ ms\b/g, "<n> ms");
const out=[];
for(const f of fs.readdirSync(a).filter(f=>f.includes("apply")).sort()){
  const A=JSON.parse(fs.readFileSync(`${a}/${f}`)),B=JSON.parse(fs.readFileSync(`${b}/${f}`));
  const kinds={};
  const n=Math.max(A.requests.length,B.requests.length);
  for(let i=0;i<n;i++){const x=A.requests[i],y=B.requests[i];
    if(!x||!y){kinds[`extra request (${(x||y).who})`]=(kinds[`extra request (${(x||y).who})`]||0)+1;continue;}
    if(norm(JSON.stringify(x))===norm(JSON.stringify(y)))continue;
    const k=[];
    const tA=x.tools.join(","),tB=y.tools.join(",");
    if(tA!==tB){const add=y.tools.filter(t=>!x.tools.includes(t)),rem=x.tools.filter(t=>!y.tools.includes(t));k.push(`tools ${add.length?"+"+add.join("+"):""}${rem.length?" -"+rem.join("-"):""}`);}
    const dB=/\[Delivered piece/.test(y.lastUser)&&!/\[Delivered piece/.test(x.lastUser); if(dB)k.push("+delivered-piece block");
    if(y.images.length!==x.images.length)k.push(`images ${x.images.length}->${y.images.length}`);
    const rest=(r)=>norm(JSON.stringify({...r,tools:0,images:0,lastUser:r.lastUser.replace(/\\n\\n\[Delivered piece[\s\S]*$/,"")}));
    if(rest(x)!==rest(y))k.push("other");
    const key=`${y.who}: ${k.join("; ")}`;kinds[key]=(kinds[key]||0)+1;}
  out.push(`${f}: ${Object.entries(kinds).map(([k,v])=>`${v}× ${k}`).join(" | ")||"identical"}`);
}
console.log(out.join("\n"));
