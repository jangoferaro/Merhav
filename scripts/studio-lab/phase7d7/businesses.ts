/** 7D.7: ten different businesses, written the way the designer writes a brief in a run (brief in the owner's language, photo reading in English). */
export type Biz = { key: string; lang: "he" | "it"; format: string; sells: string; audience: string; goal: string; stopper: string; desire: string; unique: string; photo: string; industry: string };

export const BUSINESSES: Biz[] = [
  { key: "02-pottery", lang: "he", format: "portrait 1080x1350", sells: "סדנת קרמיקה פרטית לשני משתתפים ביפו, כל אחד מכין בידיים כלי קטן לשני", audience: "זוגות וחברים, כולל מתחילים שמעולם לא נגעו בחימר", goal: "פניות בהודעה פרטית לתיאום מועד", stopper: "החומר הגולמי והחם של החימר מקרוב, עקבות אצבעות", desire: "להכין בידיים משהו קטן בשביל מישהו קרוב, בלי ניסיון", unique: "כל משתתף מכין כלי לשני; פרטי לשניים; מתאים למתחילים", photo: "terracotta clay vase in progress on a wheel, raw handmade texture, hand entering the frame, soft daylight, cluttered studio", industry: "ceramics pottery workshop craft" },
  { key: "bakery", lang: "he", format: "square 1080x1080", sells: "לחם מחמצת טרי כל בוקר במאפייה שכונתית", audience: "משפחות בשכונה", goal: "הזמנות מראש לסוף שבוע", stopper: "קרום פריך ופרוסה עם אדים", desire: "ריח של לחם טרי בבוקר", unique: "תסיסה של 36 שעות", photo: "sourdough loaf cut open on a wooden board, steam, warm morning window light, flour on the table", industry: "bakery bread food" },
  { key: "vet", lang: "it", format: "portrait 1080x1350", sells: "visita veterinaria per cuccioli con primo controllo completo", audience: "famiglie con un cucciolo nuovo", goal: "prenotazione della prima visita", stopper: "il cucciolo che guarda in camera", desire: "sapere che il cucciolo sta bene", unique: "veterinaria che fa visite a domicilio", photo: "puppy on an examination table, gloved hand, clinical white light, shallow depth of field", industry: "veterinary pets animals" },
  { key: "swim", lang: "he", format: "story 1080x1920", sells: "חוג שחייה לילדים מגיל 4 בבריכה מחוממת", audience: "הורים לילדים קטנים שחוששים מהמים", goal: "הרשמה לשיעור ניסיון", stopper: "ילד מתחת למים עם עיניים פקוחות", desire: "ביטחון של הילד במים", unique: "קבוצות של 4 ילדים", photo: "child underwater in a pool, bubbles, blue light caustics, goggles", industry: "swimming water children" },
  { key: "pizza", lang: "it", format: "square 1080x1080", sells: "pizza napoletana al forno a legna, consegna in 30 minuti", audience: "giovani e famiglie del quartiere", goal: "ordini il venerdì sera", stopper: "la mozzarella che fila", desire: "fame del venerdì", unique: "impasto a 48 ore", photo: "pizza slice lifted with stretching mozzarella, wood oven glow behind, dark background", industry: "pizza restaurant food" },
  { key: "barber", lang: "he", format: "portrait 1080x1350", sells: "תספורת וזקן במספרה קלאסית", audience: "גברים 20-45", goal: "קביעת תור", stopper: "קו חד של תספורת פייד", desire: "להרגיש מסודר לפני אירוע", unique: "כוס אספרסו ושיחה", photo: "close-up of a fade haircut, clippers, mirror reflection, warm tungsten light, vintage chair", industry: "barber hair grooming" },
  { key: "yoga", lang: "it", format: "portrait 1080x1350", sells: "corso di yoga all'alba sulla spiaggia", audience: "professionisti stressati", goal: "iscrizione al corso di un mese", stopper: "silhouette al sorgere del sole", desire: "calma prima della giornata", unique: "lezioni all'aperto in piccoli gruppi", photo: "silhouette of a person in a yoga pose on the beach at sunrise, soft pastel sky, calm sea", industry: "yoga wellness fitness" },
  { key: "florist", lang: "he", format: "square 1080x1080", sells: "זרי פרחים עונתיים במשלוח באותו יום", audience: "מי ששוכח ימי הולדת", goal: "הזמנות באתר", stopper: "צבע חזק של פרח אחד", desire: "לשמח מישהו קרוב ברגע האחרון", unique: "משלוח באותו יום עד 18:00", photo: "seasonal bouquet wrapped in kraft paper on a pastel wall, natural light, single red ranunculus", industry: "florist flowers gift" },
  { key: "accountant", lang: "he", format: "square 1080x1080", sells: "הנהלת חשבונות לעצמאים", audience: "עצמאים חדשים", goal: "פגישת היכרות", stopper: "ערימת קבלות", desire: "שקט מול מס הכנסה", unique: "מחיר קבוע לחודש", photo: "tidy desk with a laptop and a single folder, neutral office light", industry: "accounting finance professional services" },
  { key: "jewellery", lang: "it", format: "portrait 1080x1350", sells: "anelli in argento fatti a mano su misura", audience: "coppie che cercano un anello unico", goal: "appuntamento in laboratorio", stopper: "riflesso sull'argento", desire: "un oggetto che racconta una storia", unique: "si incide insieme al cliente", photo: "silver ring on a jeweller's bench, hammer marks, macro, warm side light", industry: "jewellery craft handmade" },
];

export function newQuery(b: Biz) {
  return {
    brief: `${b.sells} ${b.audience}`,
    industry: `${b.industry} ${b.sells}`,
    goal: b.goal,
    emotion: b.desire,
    principle: `${b.stopper} ${b.unique}`,
    materials: b.photo,
  };
}

