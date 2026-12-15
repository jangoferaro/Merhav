"""7D.4 E1: blind A/B sheets for the owner's own judgement.

For each brief, every final picture (the 7D.3 baseline and each E1 arm) gets a random letter. The sheets show only
the letters. Which model made which letter is in KEY-open-after-judging.json, with its sha256 printed in
key.sha256 so the key cannot be changed after the judging. The seed is random each build; build once.

    python3 build-ab.py <e1-download-dir> <baseline-dir> <out-dir>
"""
import glob, hashlib, json, os, random, secrets, sys
from PIL import Image, ImageDraw, ImageFont

e1, base, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
rng = random.Random(secrets.randbits(64))
BRIEFS = ["b01-fuori-orario", "b02-akum", "b03-bekol-shelcha"]
font = ImageFont.truetype(next(iter(glob.glob("/usr/share/fonts/**/DejaVuSans-Bold.ttf", recursive=True)), None) or "", 64) if glob.glob("/usr/share/fonts/**/DejaVuSans-Bold.ttf", recursive=True) else ImageFont.load_default()


def finals(bid):
    c = {}
    b = sorted(glob.glob(f"{base}/{bid}/02-*.png"))
    if b:
        c["baseline: 7D.3 designer, claude-opus-5-5 (effort medium)"] = b[0]
    a = sorted(glob.glob(f"{e1}/A/{bid}/[0-9][0-9]-*.png"))
    if a:
        c["A: same designer, claude-sonnet-5-5 (effort medium)"] = a[-1]
    for tag, name in [("sonnet", "B: hybrid, art spec claude-opus-5-5, built by claude-sonnet-5-5"), ("haiku", "B: hybrid, art spec claude-opus-5-5, built by claude-haiku-5-5")]:
        p = f"{e1}/B/{bid}/{tag}/final.png"
        if os.path.exists(p):
            c[name] = p
    return c


key = {}
for bid in BRIEFS:
    c = list(finals(bid).items())
    rng.shuffle(c)
    letters = "ABCD"[: len(c)]
    key[bid] = {letters[i]: name for i, (name, _) in enumerate(c)}
    w = 540
    tiles = []
    for i, (_, p) in enumerate(c):
        im = Image.open(p).convert("RGB")
        im = im.resize((w, round(im.height * w / im.width)))
        tile = Image.new("RGB", (w, im.height + 90), "white")
        tile.paste(im, (0, 90))
        ImageDraw.Draw(tile).text((w // 2 - 20, 10), letters[i], fill="black", font=font)
        tiles.append(tile)
        im.save(f"{out}/{bid}-{letters[i]}.jpg", quality=92)
    h = max(t.height for t in tiles)
    sheet = Image.new("RGB", (w * len(tiles) + 20 * (len(tiles) - 1), h), "white")
    for i, t in enumerate(tiles):
        sheet.paste(t, (i * (w + 20), 0))
    sheet.save(f"{out}/{bid}-sheet.jpg", quality=90)

blob = json.dumps(key, ensure_ascii=False, indent=2, sort_keys=True)
open(f"{out}/KEY-open-after-judging.json", "w").write(blob)
open(f"{out}/key.sha256", "w").write(hashlib.sha256(blob.encode()).hexdigest() + "\n")
print("sheets:", ", ".join(sorted(os.listdir(out))))
