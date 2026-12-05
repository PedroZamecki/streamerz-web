(() => {
  const versionLabels = document.querySelectorAll("[data-release-version]");
  const versionInput = document.getElementById("dv-version");
  if (versionLabels.length || versionInput) {
    fetch("/api/releases/latest")
      .then((response) => response.ok ? response.json() : null)
      .then((release) => {
        if (!release?.tag) return;
        for (const label of versionLabels) {
          label.textContent = (label.dataset.prefix || "") + release.tag;
          label.hidden = false;
        }
        if (versionInput && versionInput.value === versionInput.defaultValue) {
          versionInput.defaultValue = release.tag;
          versionInput.value = release.tag;
        }
      })
      .catch(() => {});
  }

  async function recommendDownload() {
    const link = document.querySelector("[data-download]");
    if (!link && !document.querySelector("[data-install-platform]")) return;
    const { userAgent, userAgentData } = navigator;
    if (/Android|iPhone|iPad|iPod|CrOS/i.test(userAgent) || userAgentData?.mobile) return;
    const platform = userAgentData?.platform || userAgent;
    const os = /Windows/i.test(platform) ? "windows" : /Linux/i.test(platform) ? "linux" : null;
    if (!os) return;

    const hints = await userAgentData?.getHighEntropyValues?.(["architecture", "bitness", "wow64"]).catch(() => null);
    if (hints?.architecture && hints.architecture !== "x86") return;
    const wow64 = os === "windows" && (hints?.wow64 || /WOW64/i.test(userAgent));
    if (hints?.bitness === "32" && !wow64) return;
    const legacy64 = /Win64; x64|Linux x86_64/i.test(userAgent);
    if (!(hints?.architecture === "x86" && hints.bitness === "64") && !legacy64 && !wow64) return;

    const name = os === "windows" ? "Windows" : "Linux";
    if (link) {
      link.href = link.dataset[os];
      link.querySelector("span").textContent = (link.dataset.downloadPrefix || "Download for ") + name;
      document.querySelector("[data-download-options]")?.removeAttribute("hidden");
    }
    document.querySelector(`[data-install-platform="${os}"]`)?.classList.add("btn-primary");
  }
  recommendDownload();

  // Homepage desktop screenshot switcher + lightbox sync
  const picker = document.getElementById("shot-picker");
  const img = document.getElementById("shot-img");
  const lightImg = document.getElementById("lightbox-img");
  const lightTitle = document.getElementById("lightbox-title");

  if (picker && img) {
    for (const btn of picker.querySelectorAll("button[data-shot-id]")) {
      btn.addEventListener("click", () => {
        const id = btn.dataset.shotId;
        const label = btn.textContent.trim();
        const alt = btn.dataset.alt || `Streamerz ${label} view`;
        const src = `/images/${id}.webp`;
        img.src = src;
        img.alt = alt;
        if (lightImg) {
          lightImg.src = src;
          lightImg.alt = alt;
        }
        if (lightTitle) lightTitle.textContent = label;
        for (const other of picker.querySelectorAll("button[data-shot-id]")) {
          other.setAttribute("aria-pressed", String(other === btn));
        }
      });
    }
  }

  // Copy-to-clipboard buttons
  for (const btn of document.querySelectorAll("[data-copy]")) {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copy);
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent || "");
        const status = document.getElementById("copy-status");
        status.textContent = btn.dataset.copied || "Copied";
        setTimeout(() => { status.textContent = ""; }, 1600);
      } catch {}
    });
  }

  const pair = new URLSearchParams(location.search).get("pair");
  if (pair && /^[a-f0-9-]{36}$/i.test(pair)) {
    for (const link of document.querySelectorAll("[data-language-link]")) {
      const target = new URL(link.href);
      target.searchParams.set("pair", pair);
      link.href = target.href;
    }
  }

  const mobileNav = document.getElementById("mobile-nav");
  const mobileTrigger = document.querySelector('[popovertarget="mobile-nav"]');
  if (typeof mobileNav?.hidePopover === "function") {
    document.addEventListener("focusin", ({ target }) => {
      if (target !== mobileTrigger && !mobileNav.contains(target) && mobileNav.matches(":popover-open")) {
        mobileNav.hidePopover();
      }
    });
  }

  // Progressive enhancement fallback: invoker commands (command / commandfor)
  if (!("commandForElement" in HTMLButtonElement.prototype)) {
    document.addEventListener("click", (event) => {
      const btn = event.target.closest("button[command][commandfor]");
      if (!btn) return;
      const target = document.getElementById(btn.getAttribute("commandfor"));
      if (!target) return;
      const cmd = btn.getAttribute("command");
      if (cmd === "show-modal" && typeof target.showModal === "function") target.showModal();
      else if (cmd === "close" && typeof target.close === "function") target.close();
      else if (cmd === "toggle-popover" && typeof target.togglePopover === "function") target.togglePopover();
      else if (cmd === "hide-popover" && typeof target.hidePopover === "function") target.hidePopover();
    });
  }

  // Progressive enhancement fallback: click-outside light dismiss on dialog[closedby="any"]
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let downOut = false;
      dialog.addEventListener("pointerdown", (e) => { downOut = isOutside(e, dialog); });
      dialog.addEventListener("pointerup", (e) => {
        if (downOut && isOutside(e, dialog)) dialog.close();
      });
    }
  }

  // Progressive enhancement fallback: anchor positioning when position-area is absent
  if (!CSS.supports("position-area", "bottom")) {
    for (const popover of document.querySelectorAll("[popover]")) {
      popover.addEventListener("beforetoggle", (event) => {
        if (event.newState !== "open") return;
        const trigger = document.querySelector(`[popovertarget="${popover.id}"]`);
        if (!trigger) return;
        const rect = trigger.getBoundingClientRect();
        popover.style.position = "fixed";
        popover.style.top = Math.round(rect.bottom) + "px";
        if (popover.id === "theme-menu") {
          popover.style.setProperty("--theme-anchor", (rect.left + rect.width / 2) + "px");
          return;
        }
        popover.style.right = Math.max(12, Math.round(window.innerWidth - rect.right)) + "px";
        popover.style.left = "auto";
      });
    }
  }
})();
