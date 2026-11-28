import { iconEl } from "./icons.js";

export function iconButton(icon, label, title = label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "icon-btn";
  button.title = title;
  button.setAttribute("aria-label", label);
  button.append(iconEl(icon, 15));
  return button;
}

export function listRow(title, subtitle, ...buttons) {
  const row = document.createElement("div");
  row.className = "list-row";
  const meta = document.createElement("div");
  meta.className = "list-row-meta";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const detail = document.createElement("p");
  detail.textContent = subtitle;
  const actions = document.createElement("div");
  actions.className = "btn-row";
  actions.append(...buttons);
  meta.append(heading, detail);
  row.append(meta, actions);
  return row;
}
