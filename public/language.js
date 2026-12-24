// Language menu. The site follows the browser's languages until a visitor picks one; the pick is a
// cookie so the Worker (or `npm run dev`) serves that language at the same URL.
(() => {
  const name = "streamerz-language";
  const supported = ["en", "pt-BR"];
  const root = document.documentElement;

  function savedChoice() {
    const value = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(document.cookie)?.[1];
    return supported.includes(value) ? value : "browser";
  }

  function browserLocale() {
    for (const language of navigator.languages?.length ? navigator.languages : [navigator.language]) {
      const base = String(language).toLowerCase().split("-")[0];
      if (base === "pt") return "pt-BR";
      if (base === "en") return "en";
    }
    return "en";
  }

  const localeFor = (choice) => choice === "browser" ? browserLocale() : choice;

  // Unknown URLs share one static 404 document in both languages.
  const missing = document.querySelectorAll("[data-missing]");
  if (missing.length) {
    root.lang = localeFor(savedChoice());
    if (root.lang === "pt-BR") {
      const labels = JSON.parse(document.getElementById("fallback-labels").dataset.pt);
      for (const item of document.querySelectorAll(".site-header *, .site-footer *, .skip-link")) {
        if (!item.childElementCount && Object.hasOwn(labels, item.textContent)) {
          item.textContent = labels[item.textContent];
        }
        for (const attr of ["title", "aria-label", "data-theme-label", "data-theme-name"]) {
          const text = item.getAttribute(attr);
          if (Object.hasOwn(labels, text)) item.setAttribute(attr, labels[text]);
        }
      }
    }
    for (const article of missing) {
      article.hidden = article.dataset.missing !== root.lang;
      if (!article.hidden) document.title = article.querySelector("h1").textContent + " | Streamerz";
    }
  }

  function store(choice) {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = choice === "browser"
      ? `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
      : `${name}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }

  // A /pt-br/ address always answers in Portuguese, so another language is at the plain one.
  function reload() {
    const plain = location.pathname.replace(/^\/pt-br(?=\/|$)/, "") || "/";
    if (plain === location.pathname) location.reload();
    else location.replace(plain + location.search + location.hash);
  }

  // A page restored from the back/forward cache may be in a language chosen since.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && localeFor(savedChoice()) !== root.lang) reload();
  });

  const trigger = document.getElementById("language-trigger");
  const menu = document.getElementById("language-menu");
  if (!trigger || typeof menu?.hidePopover !== "function") return;

  const buttons = [...menu.querySelectorAll("[data-language-choice]")];
  function mark(choice) {
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.languageChoice === choice));
    }
  }

  mark(savedChoice());
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const choice = button.dataset.languageChoice;
      store(choice);
      mark(savedChoice());
      menu.hidePopover();
      if (localeFor(choice) !== root.lang) reload();
    });
  }
  document.addEventListener("focusin", ({ target }) => {
    if (target !== trigger && !menu.contains(target) && menu.matches(":popover-open")) menu.hidePopover();
  });
  trigger.disabled = false;
})();
