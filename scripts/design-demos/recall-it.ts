import { recallSchool } from "../../server/modules/design/school";
import { recallRefs } from "../../server/modules/design/library";
for (const q of ["tipografia gerarchia manifesto", "colore contrasto leggibilità", "profumo lusso fotografia prodotto", "griglia impaginazione", "poster typography hierarchy", "טיפוגרפיה היררכיה פוסטר"]) {
  console.log(q, "| school", recallSchool(q, 6, "it").length, "| refs", recallRefs(q, 3).length);
}
process.exit(0);
