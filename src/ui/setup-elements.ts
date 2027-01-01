import { setIcon } from "obsidian";

export function el<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const node = parent.ownerDocument.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}
export function icon(parent: HTMLElement, name: string) {
  const mark = el(parent, "span", "tp-symbol");
  mark.setAttribute("aria-hidden", "true");
  setIcon(mark, name);
}
export function button(parent: HTMLElement, label: string, action: () => void, cls = "") {
  const btn = el(parent, "button", cls, label);
  btn.type = "button";
  btn.onclick = action;
  return btn;
}
export function check(parent: HTMLElement, label: string, checked: boolean, action: (next: boolean) => void) {
  const wrap = el(parent, "label", "tp-check");
  const input = el(wrap, "input");
  input.type = "checkbox";
  input.checked = checked;
  input.onchange = () => action(input.checked);
  el(wrap, "span", "", label);
  return input;
}
