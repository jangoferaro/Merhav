import { ENV } from "../env";
import { translate } from "../../shared/i18n";
import { paddleSandbox } from "./paddle";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const T = (k: Parameters<typeof translate>[1]) => esc(translate("it", k));

/** The page Paddle's payment window opens on. It holds nothing about the owner: the sale is known to Paddle by the number in the address. */
export const payPage = () => `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${T("pay.title")} · AIGENTI</title>
<style>
body{margin:0;min-height:100svh;display:grid;place-items:center;background:#fefaf3;color:#25201c;font:17px/1.6 Manrope,Inter,system-ui,sans-serif}
main{max-width:26rem;padding:2rem 1.5rem;box-sizing:border-box}
strong{display:block;margin-bottom:1.75rem;font-size:1.1rem}
h1{font-size:1.75rem;line-height:1.2;margin:0 0 .5rem}
p{margin:0 0 1.5rem;color:#5b524b}
nav{display:flex;flex-wrap:wrap;gap:.75rem}
[hidden]{display:none}
a,button{font:inherit;font-weight:600;padding:.7rem 1.25rem;border-radius:.6rem;border:1px solid #d9cfc4;background:#fff;color:#25201c;text-decoration:none;cursor:pointer}
button{background:#c93f12;border-color:#c93f12;color:#fff}
:focus-visible{outline:3px solid #25201c;outline-offset:2px}
</style></head><body><main><strong>AIGENTI.it</strong><h1>${T("pay.title")}</h1><p id="say" role="status">${T("pay.opening")}</p><nav id="ways" hidden><button type="button" id="again">${T("pay.again")}</button><a href="/plan">${T("pay.back")}</a></nav></main>
<script src="https://cdn.paddle.com/paddle/v2/paddle.js"></script>
<script src="/paga.js" data-token="${esc(process.env.PADDLE_CLIENT_TOKEN ?? "")}" data-sandbox="${paddleSandbox() ? 1 : ""}" data-done="${esc(ENV.publicUrl)}/plan?paid=1" data-closed="${T("pay.closed")}" data-failed="${T("pay.failed")}" data-none="${T("pay.none")}"></script></body></html>`;

export const PAY_SCRIPT = `(function () {
  var c = document.currentScript.dataset, el = function (id) { return document.getElementById(id); }, paid = false;
  function say(text) { el("say").textContent = text; el("ways").hidden = false; }
  el("again").onclick = function () { location.reload(); };
  if (!/[?&]_ptxn=txn_/.test(location.search)) { el("again").hidden = true; return say(c.none); }
  if (!window.Paddle) return say(c.failed);
  if (c.sandbox) Paddle.Environment.set("sandbox");
  // With "_ptxn" in the address, Paddle opens that sale by itself.
  Paddle.Initialize({
    token: c.token,
    checkout: { settings: { displayMode: "overlay", theme: "light", locale: "it", successUrl: c.done } },
    eventCallback: function (e) {
      if (e.name === "checkout.completed") paid = true;
      if (e.name === "checkout.closed" && !paid) say(c.closed);
      if (e.name === "checkout.error") say(c.failed);
    }
  });
})();
`;
