/** A piece of music made of numbers, for tests: a low blow on every beat, almost nothing before it opens. */
export function tune(o: { bpm: number; bars: number; opens?: number; lead?: number }): Buffer {
  const rate = 24_000, step = 60 / o.bpm, lead = o.lead ?? 0, long = lead + o.bars * 4 * step, n = Math.round(long * rate), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  const opens = o.opens === undefined ? -1 : lead + o.opens * 4 * step;
  for (let i = 0; i < n; i++) {
    const t = i / rate, since = (((t - lead) % step) + step) % step, open = t >= opens - 1e-6, x = t < lead ? 0 : Math.exp(-since * 14) * Math.sin(2 * Math.PI * 70 * since) * (open ? 0.7 : 0.12) + (open ? 0.12 * Math.sin(2 * Math.PI * 440 * t) : 0.02 * Math.sin(2 * Math.PI * 330 * t));
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32_000), 44 + i * 2);
  }
  return b;
}
