/**
 * The curated Hairline figures a business page may carry as its optional signature (design toolkit, DESIGN_TOOLKIT).
 * Hairline 0.5.1 by Lucas Marques, MIT (licence notice kept with the shipped engine: client/src/site/hairline/).
 * Only ready figures from the library, chosen for objects small businesses really work with; no figure is written at
 * run time. Each carries its accessible name per market (the library's default label is English).
 */
export const HAIRLINE_FIGURES = ["phone", "laptop", "padlock", "plug", "rail", "loupe", "lockers", "router", "keyboard", "turntable", "drawer", "basket"] as const;
export type HairlineFigure = (typeof HAIRLINE_FIGURES)[number];

/** What each figure shows, and the kind of business whose real object it is (for the CEO's choice with the owner). */
export const HAIRLINE_INFO: Record<HairlineFigure, { shows: string; fits: string; label: { he: string; it: string } }> = {
  phone: { shows: "a phone in layers (glass, board, battery, shell) that open under the pointer", fits: "phone repair, phone and accessories shops", label: { he: "איור קו של טלפון שנפתח לשכבותיו", it: "Illustrazione al tratto di un telefono che si apre nei suoi strati" } },
  laptop: { shows: "a thin laptop whose lid follows the pointer", fits: "computer repair, IT support, laptop shops", label: { he: "איור קו של מחשב נייד שהמכסה שלו נפתח", it: "Illustrazione al tratto di un portatile che apre il coperchio" } },
  padlock: { shows: "a padlock whose shackle lifts open as the pointer comes near", fits: "locksmiths, security installers, storage", label: { he: "איור קו של מנעול שנפתח", it: "Illustrazione al tratto di un lucchetto che si apre" } },
  plug: { shows: "a wall socket and a plug the pointer draws toward it", fits: "electricians, appliance repair", label: { he: "איור קו של תקע ושקע חשמל", it: "Illustrazione al tratto di una spina e una presa" } },
  rail: { shows: "a garment rail whose hangers rock as the pointer brushes them", fits: "tailors, clothing shops, dry cleaners, costume rental", label: { he: "איור קו של מתלה בגדים עם קולבים", it: "Illustrazione al tratto di un appendiabiti con grucce" } },
  loupe: { shows: "a stand loupe dragged over a ruled sheet", fits: "jewellers, watchmakers, print shops, proofreading", label: { he: "איור קו של זכוכית מגדלת על דף", it: "Illustrazione al tratto di una lente d'ingrandimento su un foglio" } },
  lockers: { shows: "a bank of twelve lockers; the one under the pointer opens", fits: "gyms, studios with changing rooms, storage", label: { he: "איור קו של שורת לוקרים", it: "Illustrazione al tratto di una fila di armadietti" } },
  router: { shows: "a router whose antennas lean toward the pointer", fits: "internet and network installers, home tech support", label: { he: "איור קו של נתב עם אנטנות", it: "Illustrazione al tratto di un router con le antenne" } },
  keyboard: { shows: "a keyboard whose keys sink under the pointer", fits: "typing and office services, IT, keyboard repair", label: { he: "איור קו של מקלדת", it: "Illustrazione al tratto di una tastiera" } },
  turntable: { shows: "blocks on a turntable that spins on a flick", fits: "record shops, DJs, music lessons", label: { he: "איור קו של פטיפון מסתובב", it: "Illustrazione al tratto di un giradischi che gira" } },
  drawer: { shows: "a cabinet of three drawers; the one at the pointer's height slides out", fits: "carpenters, furniture makers, organisers", label: { he: "איור קו של שידת מגירות", it: "Illustrazione al tratto di una cassettiera" } },
  basket: { shows: "a wire basket that tilts toward the pointer", fits: "grocers, market stalls, delivery of produce", label: { he: "איור קו של סל קניות", it: "Illustrazione al tratto di un cestino della spesa" } },
};
