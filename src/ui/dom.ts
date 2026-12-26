/** Tiny DOM helpers so the UI code reads clearly without a framework. */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: { class?: string; text?: string; html?: never; title?: string } = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (attrs.class) e.className = attrs.class;
  if (attrs.text !== undefined) e.textContent = attrs.text;
  if (attrs.title) e.title = attrs.title;
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    e.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return e;
}

export function button(label: string, onClick: () => void, cls = "btn", disabled = false): HTMLButtonElement {
  const b = el("button", { class: cls, text: label });
  b.disabled = disabled;
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!b.disabled) onClick();
  });
  return b;
}

export function clear(e: HTMLElement): void {
  while (e.firstChild) e.removeChild(e.firstChild);
}
