(() => {
  const key = "streamerz.theme";
  const choices = ["system", "light", "dark"];
  const media = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const colors = [...document.querySelectorAll('meta[name="theme-color"]')];
  const systemMedia = colors.map((tag) => tag.media);
  let buttons = [];
  let trigger;

  function savedChoice() {
    try {
      const saved = localStorage.getItem(key);
      if (choices.includes(saved)) return saved;
    } catch {}
    return "system";
  }

  let choice = savedChoice();
  function apply() {
    const theme = choice === "system" ? (media.matches ? "dark" : "light") : choice;
    root.dataset.theme = theme;
    root.dataset.themeMode = choice;
    if (trigger) {
      const labels = Object.fromEntries(buttons.map((button) => [
        button.dataset.themeChoice, button.dataset.themeName,
      ]));
      const palette = labels[theme];
      const label = choice === "system" ? `${labels.system} (${palette})` : palette;
      trigger.setAttribute("aria-label", `${trigger.dataset.themeLabel}, ${label}`);
    }
    for (const [i, tag] of colors.entries()) {
      tag.media = choice === "system" ? systemMedia[i] : systemMedia[i].includes(theme) ? "all" : "not all";
    }
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === choice));
    }
  }

  apply();
  media.addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) {
      choice = savedChoice();
      apply();
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    trigger = document.getElementById("theme-trigger");
    const menu = document.getElementById("theme-menu");
    if (!trigger || typeof menu?.hidePopover !== "function") return;

    document.addEventListener("focusin", ({ target }) => {
      if (target !== trigger && !menu.contains(target) && menu.matches(":popover-open")) {
        menu.hidePopover();
      }
    });

    buttons = [...menu.querySelectorAll("[data-theme-choice]")];
    for (const button of buttons) {
      button.addEventListener("click", () => {
        choice = button.dataset.themeChoice;
        try {
          localStorage.setItem(key, choice);
        } catch {}
        apply();
        menu.hidePopover();
      });
    }
    apply();
    trigger.disabled = false;
  });
})();
