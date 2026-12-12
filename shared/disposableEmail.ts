/**
 * Throwaway inbox services: an address made in seconds, verified, and thrown away, would bring a new
 * free trial each time. The common ones (and their subdomains) are refused at sign-up.
 */
const DOMAINS = new Set(
  `mailinator.com mailinator.net mailinator.org guerrillamail.com guerrillamail.net guerrillamail.org guerrillamail.biz guerrillamail.de sharklasers.com grr.la
  guerrillamailblock.com pokemail.net spam4.me 10minutemail.com 10minutemail.net 10minutemail.co.uk 10minemail.com 20minutemail.com temp-mail.org temp-mail.io
  tempmail.com tempmail.net tempmail.dev tempmailo.com tempmail.plus tempr.email tempinbox.com throwawaymail.com yopmail.com yopmail.net yopmail.fr
  cool.fr.nf jetable.fr.nf nospam.ze.tc nomail.xl.cx mega.zik.dj speed.1s.fr courriel.fr.nf moncourrier.fr.nf monemail.fr.nf monmail.fr.nf
  trashmail.com trashmail.de trashmail.net trashmail.io wegwerfmail.de wegwerfmail.net getnada.com nada.email dispostable.com maildrop.cc mailnesia.com
  mintemail.com mohmal.com emailondeck.com fakeinbox.com fakemail.net mailcatch.com mytemp.email tempail.com spambox.us spamgourmet.com mailpoof.com
  burnermail.io inboxkitten.com 1secmail.com 1secmail.net 1secmail.org esiix.com wwjmp.com xojxe.com yoggm.com emailfake.com email-fake.com
  dropmail.me 33mail.com anonaddy.me mail.tm mailto.plus fexpost.com fexbox.org mailbox.in.ua chitthi.in luxusmail.org minutemail.co tmail.ws
  tmpmail.org tmpmail.net tmpeml.com tempmailaddress.com discard.email discardmail.com discardmail.de mvrht.net harakirimail.com mailsac.com
  inboxbear.com mailforspam.com spamfree24.org trbvm.com vomoto.com zetmail.com etranquil.com gufum.com`.split(/\s+/).filter(Boolean)
);

export function isDisposableEmail(email: string) {
  const domain = email.toLowerCase().trim().split("@")[1] ?? "";
  if (!domain) return false;
  const parts = domain.split(".");
  // The domain itself or any parent of it (x.mailinator.com).
  return parts.some((_, i) => DOMAINS.has(parts.slice(i).join(".")));
}
