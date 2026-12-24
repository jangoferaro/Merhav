// Prints the product sheet (docs/product-he.md is made from it): npx tsx scripts/product-facts.ts
import { productFacts } from "../server/modules/productFacts";
console.log(`# BEESNESS.ai: המוצר, במדויק\n\nנוצר מהקוד (מסלולים, מחירים ותוספות מתעדכנים לבד).\n\n${productFacts()}`);
