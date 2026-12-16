/**
 * Gives every form field an accessible name. Our <Label> sits next to its field rather than wrapping
 * it, so screen readers would not connect the two: this links each field to the label before it
 * (aria-labelledby), and falls back to the placeholder for fields without a visible label.
 */
let seq = 0;

function nameFields(root: ParentNode) {
  for (const label of root.querySelectorAll<HTMLLabelElement>("label[data-autolabel]")) {
    if (!label.id) label.id = `lbl-${++seq}`;
    let field: Element | null = null;
    for (let el = label.nextElementSibling; el && !field; el = el.nextElementSibling)
      field = el.matches("input,select,textarea") ? el : el.querySelector("input,select,textarea");
    if (field && !field.hasAttribute("aria-labelledby") && !field.hasAttribute("aria-label") && !field.id) field.setAttribute("aria-labelledby", label.id);
  }
  for (const field of root.querySelectorAll<HTMLInputElement>("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea")) {
    if (field.hasAttribute("aria-labelledby") || field.hasAttribute("aria-label") || field.closest("label") || (field.id && document.querySelector(`label[for="${field.id}"]`))) continue;
    const name = field.getAttribute("placeholder") || field.getAttribute("title") || field.getAttribute("name");
    if (name) field.setAttribute("aria-label", name);
  }
}

export function startA11y() {
  let pending = false;
  const run = () => {
    pending = false;
    nameFields(document);
  };
  new MutationObserver(() => {
    if (!pending) {
      pending = true;
      requestAnimationFrame(run);
    }
  }).observe(document.body, { childList: true, subtree: true });
  run();
}
