/**
 * A name typed by someone (a customer's name, a business name) that goes into a message we send:
 * kept as a name, never as a link. Word by word (no backtracking on long input): a word that is an
 * address (http://, www., or name.tld with a common ending) is dropped.
 */
const TLD = /\.(com|net|org|info|biz|io|co|il|it|uk|de|fr|es|eu|me|app|dev|xyz|link|site|online|shop|store|top|club|ly|to|ru|cn|tk|ml|ga|cf|gq|page|click|live|vip|work)(\/|$|[?#:])/i;
export function noLinks(s: string, max = 120) {
  return s
    .slice(0, 2000)
    .split(/\s+/)
    .filter((w) => w && !/^(https?:|www\.)/i.test(w) && !/[/\\]{2}/.test(w) && !TLD.test(w.replace(/[),.;!?]+$/, "") + ""))
    .join(" ")
    .trim()
    .slice(0, max);
}
