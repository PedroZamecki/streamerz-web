// The search box of every page (Ctrl K or /). Its list is fetched the first time it opens and kept in memory.
const lang = document.documentElement.lang === "pt-BR" ? "pt-BR" : "en";
const dialog = document.getElementById("site-search");
const input = dialog?.querySelector("input");
const list = dialog?.querySelector("[role=listbox]");
const note = dialog?.querySelector("[data-search-note]");
// A row of each kind and the words come from Page.astro, with its icons and in the page's language.
const rowTemplates = dialog
  ? Object.fromEntries([...dialog.querySelector("template").content.children].map((row) => [row.dataset.kind, row]))
  : null;
const words = dialog?.dataset;
const MOST = 40;
const BONUS = { page: 12, guide: 10, overlay: 8 };
let entries = null;
let defaults = null;
let loading = null;
let chosen = -1;
let lastQuery = null;
let scrolled = false;

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function load() {
  loading ??= fetch(`/search/${lang}.json`, { signal: AbortSignal.timeout(15000) })
    .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.json(); })
    .then((found) => {
      entries = found.map(([name, kind, href, group = ""]) => {
        const key = plain(name);
        return {
          name,
          kind,
          href,
          group,
          key,
          spaced: ` ${key}`,
          all: group ? plain(`${name} ${group}`) : key,
          base: (BONUS[kind] ?? 0) - key.length / 50,
        };
      });
      defaults = entries.filter(({ kind }) => kind === "page" || kind === "guide");
    })
    // A failed download is tried again with the next key.
    .finally(() => { loading = null; });
  return loading;
}

function find(query) {
  if (!query) return defaults;
  const terms = query.split(/\s+/);
  const whole = terms.length > 1 ? terms.join(" ") : query;
  const spacedTerms = terms.map((term) => ` ${term}`);
  const hits = [];
  for (const entry of entries) {
    if (!terms.every((term) => entry.all.includes(term))) continue;
    const { key, spaced, base } = entry;
    const points = base
      + (key === whole ? 100 : key.startsWith(whole) ? 60 : key.includes(whole) ? 30 : 0)
      + (spacedTerms.every((term) => spaced.includes(term)) ? 20 : 0);
    hits.push([points, entry]);
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, MOST).map(([, entry]) => entry);
}

function choose(index, scroll = true) {
  const options = list.children;
  if (!options.length) {
    chosen = -1;
    return input.removeAttribute("aria-activedescendant");
  }
  const next = (index + options.length) % options.length;
  if (chosen >= 0 && chosen < options.length && chosen !== next) {
    options[chosen].setAttribute("aria-selected", "false");
  }
  chosen = next;
  options[chosen].setAttribute("aria-selected", "true");
  input.setAttribute("aria-activedescendant", options[chosen].id);
  if (scroll) {
    scrolled = true;
    options[chosen].scrollIntoView({ block: "nearest" });
  }
}

async function show() {
  if (!entries) {
    try { await load(); } catch {
      note.textContent = words.offline;
      note.hidden = false;
      return;
    }
  }
  const query = plain(input.value).trim();
  if (query === lastQuery) return;
  lastQuery = query;
  const found = find(query);
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < found.length; i += 1) {
    const { name, kind, href, group } = found[i];
    const row = rowTemplates[kind].cloneNode(true);
    row.id = `search-${i}`;
    row.href = href;
    row.setAttribute("aria-selected", i === 0 ? "true" : "false");
    row.children[1].textContent = name;
    row.children[2].textContent = group || words[kind] || "";
    fragment.appendChild(row);
  }
  list.replaceChildren(fragment);
  if (scrolled) {
    list.scrollTop = 0;
    scrolled = false;
  }
  note.textContent = words.empty;
  note.hidden = found.length > 0;
  chosen = found.length ? 0 : -1;
  if (chosen === 0) input.setAttribute("aria-activedescendant", "search-0");
  else input.removeAttribute("aria-activedescendant");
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
  list.addEventListener("scroll", () => { scrolled = true; }, { passive: true });
  list.addEventListener("pointermove", (event) => {
    const option = event.target.closest("[role=option]");
    if (option && option.getAttribute("aria-selected") !== "true") choose(Number(option.id.slice(7)), false);
  });
  // A result on this same page only moves it, so the box has to close by itself.
  list.addEventListener("click", (event) => {
    if (event.target.closest("[role=option]")) dialog.close();
  });
}
