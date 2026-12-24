// The search box of every page (Ctrl K or /). Its list is fetched the first time it opens and kept in memory.
import { iconEl } from "./icons.js";
import { translator } from "./i18n.js";

const lang = document.documentElement.lang === "pt-BR" ? "pt-BR" : "en";
const t = translator(lang);
const dialog = document.getElementById("search");
const input = dialog?.querySelector("input");
const list = dialog?.querySelector("[role=listbox]");
const note = dialog?.querySelector("[data-search-note]");
const ICON = { page: "arrow-right", guide: "book-open", overlay: "layers", trigger: "zap", action: "play" };
const KIND = { guide: t("Guide"), overlay: t("Overlay"), trigger: t("Trigger"), action: t("Action") };
const MOST = 40;
let entries = null;
let loading = null;
let chosen = 0;

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function load() {
  loading ??= fetch(`/search/${lang}.json`, { signal: AbortSignal.timeout(15000) })
    .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.json(); })
    .then((rows) => { entries = rows.map(([name, kind, href, group = ""]) => ({ name, kind, href, group, key: plain(name), all: plain(`${name} ${group}`) })); })
    // A failed download is tried again with the next key.
    .finally(() => { loading = null; });
  return loading;
}

function find(text) {
  const terms = plain(text).split(/\s+/).filter(Boolean);
  if (!terms.length) return entries.filter(({ kind }) => kind === "page" || kind === "guide");
  const whole = terms.join(" ");
  const score = ({ key, all, kind }) => {
    if (!terms.every((term) => all.includes(term))) return -1;
    return (key === whole ? 100 : key.startsWith(whole) ? 60 : key.includes(whole) ? 30 : 0)
      + (terms.every((term) => ` ${key}`.includes(` ${term}`)) ? 20 : 0)
      + (kind === "page" ? 12 : kind === "guide" ? 10 : kind === "overlay" ? 8 : 0) - key.length / 50;
  };
  return entries.map((entry) => [score(entry), entry]).filter(([points]) => points >= 0)
    .sort((a, b) => b[0] - a[0]).slice(0, MOST).map(([, entry]) => entry);
}

function choose(index) {
  const options = list.children;
  if (!options.length) return input.removeAttribute("aria-activedescendant");
  chosen = (index + options.length) % options.length;
  for (const [i, option] of [...options].entries()) option.setAttribute("aria-selected", String(i === chosen));
  input.setAttribute("aria-activedescendant", options[chosen].id);
  return options[chosen].scrollIntoView({ block: "nearest" });
}

async function show() {
  if (!entries) {
    try { await load(); } catch {
      note.textContent = t("Search is not available right now. Check your connection.");
      note.hidden = false;
      return;
    }
  }
  const found = find(input.value);
  list.replaceChildren(...found.map(({ name, kind, href, group }, i) => {
    const row = document.createElement("a");
    row.id = `search-${i}`;
    row.href = href;
    row.setAttribute("role", "option");
    row.tabIndex = -1;
    const title = document.createElement("span");
    title.textContent = name;
    const where = document.createElement("small");
    where.textContent = group || KIND[kind] || "";
    row.append(iconEl(ICON[kind], 16), title, where);
    return row;
  }));
  note.textContent = t("Nothing found.");
  note.hidden = found.length > 0;
  choose(0);
}

function open() {
  if (dialog.open) return;
  dialog.showModal();
  input.select();
  show();
}

if (dialog) {
  for (const button of document.querySelectorAll("[data-search-open]")) button.addEventListener("click", open);
  addEventListener("keydown", (event) => {
    const typing = event.target.closest?.("input, textarea, select, [contenteditable]");
    if ((event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) || (event.key === "/" && !typing)) {
      event.preventDefault();
      open();
    }
  });
  input.addEventListener("input", show);
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") choose(chosen + 1);
    else if (event.key === "ArrowUp") choose(chosen - 1);
    else if (event.key === "Enter") list.children[chosen]?.click();
    else return;
    event.preventDefault();
  });
  list.addEventListener("pointermove", (event) => {
    const option = event.target.closest("[role=option]");
    if (option && option.getAttribute("aria-selected") !== "true") choose([...list.children].indexOf(option));
  });
  // A result on this same page only moves it, so the box has to close by itself.
  list.addEventListener("click", (event) => {
    if (event.target.closest("[role=option]")) dialog.close();
  });
}
