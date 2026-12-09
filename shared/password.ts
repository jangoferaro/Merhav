/**
 * One password check for the server and the form, so both say the same thing. Length and a short
 * list of what people really guess first (NIST 800-63B): no rules about symbols or capitals.
 */
export const PASSWORD_MIN = 10;

// Words people build passwords from, in the markets we serve (Latin and Hebrew keyboards).
const WORDS = new Set(
  `password passw0rd pass passwd admin administrator login welcome letmein qwerty qwertz azerty asdf zxcv iloveyou love lover
  secret master monkey dragon football soccer baseball calcio juventus milan inter roma napoli lazio maccabi hapoel beitar
  sunshine princess shadow superman batman michael jessica charlie freedom whatever trustno1 hello hallo ciao amore
  tesoro ciaociao forza italia israel shalom user test guest default changeme example company business studio shop
  google facebook instagram whatsapp apple samsung computer internet summer winter spring autumn
  שלום סיסמה סיסמא אהבה ישראל מכבי הפועל ביתר בית עסק אני משתמש חנות
  iloveu abc abcd abcde abcdef qwe qwer qwert asd zxc aaa`
    .split(/\s+/)
    .filter(Boolean)
);

// Whole passwords from the most common lists that pass the length rule.
const COMMON = new Set(
  `1234567890 0987654321 1111111111 0000000000 1234512345 1122334455 1029384756 qwertyuiop asdfghjkl zxcvbnm123
  1q2w3e4r5t 1q2w3e4r5t6y q1w2e3r4t5 1qaz2wsx3edc qazwsxedc qazwsxedcrfv zaq12wsx password12 password123 password1234
  iloveyou12 iloveyou123 qwerty1234 qwerty12345 qwerty123456 abcd123456 abc1234567 a123456789 123456789a 1234567890a
  123456789q q123456789 aa12345678 1234qwer 12345qwert 123qweasd 123qweasdzxc qwe123qwe asdasdasd123`
    .split(/\s+/)
    .filter(Boolean)
);

// Rows and runs people slide a finger along.
const RUNS = ["0123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm", "1qaz2wsx3edc4rfv", "qazwsxedcrfvtgb", "/'קראטוןםפ", "שדגכעיחלךף", "זסבהנמצתץ", "אבגדהוזחטיכלמנסעפצקרשת"];

/** True when the text is one run of the keyboard or alphabet, forwards or backwards (wrapping digits). */
function isRun(s: string) {
  if (s.length < 3) return false;
  for (const r of RUNS) for (const row of [r, [...r].reverse().join("")]) {
    const doubled = row + row;
    if (doubled.includes(s)) return true;
  }
  return false;
}

/** True when the text is a shorter piece said again and again ("abcabcabc", "1212121212"). */
function isRepeat(s: string) {
  for (let n = 1; n <= s.length / 2; n++) {
    const piece = s.slice(0, n);
    if (piece.repeat(Math.ceil(s.length / n)).slice(0, s.length) === s) return true;
  }
  return false;
}

/** The meaningful part, with digits and symbols at the ends taken off ("Shalom2024!" → "shalom"). */
const core = (s: string) => s.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");

export type PasswordContext = { email?: string; name?: string; business?: string };

/** Pieces of the person and the business that make a password easy to guess for someone who knows them. */
function personalTokens(ctx: PasswordContext) {
  const parts = [ctx.email?.split("@")[0] ?? "", ctx.name ?? "", ctx.business ?? ""];
  const tokens = new Set<string>();
  for (const p of parts) {
    const lower = p.toLowerCase();
    if (lower.replace(/[^\p{L}\p{N}]/gu, "").length >= 4) tokens.add(lower.replace(/[^\p{L}\p{N}]/gu, ""));
    for (const w of lower.split(/[\s._\-+@,]+/u)) if (w.length >= 4) tokens.add(w);
  }
  return [...tokens];
}

/** Null when the password is fine, otherwise the message key that says why not. */
export function passwordProblem(pw: string, ctx: PasswordContext = {}): "err.passwordShort" | "err.passwordWeak" | "err.passwordPersonal" | null {
  if ([...pw].length < PASSWORD_MIN) return "err.passwordShort";
  const s = pw.toLowerCase();
  if (personalTokens(ctx).some((t) => s.includes(t))) return "err.passwordPersonal";
  if (COMMON.has(s)) return "err.passwordWeak";
  if (new Set(s).size < 4 || isRepeat(s) || isRun(s)) return "err.passwordWeak";
  const c = core(s);
  if (c.length < 4 || WORDS.has(c) || isRun(c) || isRepeat(c)) return "err.passwordWeak";
  // A word and a run of digits: "ciao123456", "shalom1234".
  const digits = s.replace(/\D/g, "");
  if (WORDS.has(s.replace(/[^\p{L}]/gu, "")) && (isRun(digits) || isRepeat(digits) || digits.length <= 4)) return "err.passwordWeak";
  return null;
}
