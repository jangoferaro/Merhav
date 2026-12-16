/** A price as the owner typed it. A bare number ("120", "35,50") gets the market's currency; any other text is kept. */
export function priceLabel(intl: string, currency: string, price: string) {
  const p = price.trim();
  if (!/^\d+([.,]\d{1,2})?$/.test(p)) return price;
  const n = Number(p.replace(",", "."));
  return new Intl.NumberFormat(intl, { style: "currency", currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
}
