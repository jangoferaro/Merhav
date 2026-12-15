import sharp from "sharp";
const [a, b] = process.argv.slice(2);
const A = await sharp(a).raw().toBuffer({ resolveWithObject: true }), B = await sharp(b).raw().toBuffer({ resolveWithObject: true });
let diff = 0, max = 0; const n = A.data.length;
for (let i = 0; i < n; i++) { const d = Math.abs(A.data[i] - B.data[i]); if (d > 8) diff++; if (d > max) max = d; }
console.log(JSON.stringify({ size: [A.info.width, A.info.height, B.info.width, B.info.height], channelsOver8: diff, pct: +(100 * diff / n).toFixed(3), max }));
