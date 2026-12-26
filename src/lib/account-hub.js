import { apiJson, downloadOverlayZip, formatMoney, getAuthClient, getPilotConfig } from "./client-api.js";
import { siteOrigin } from "./site.js";
import { t } from "./words.js";

let uiMod = null;
const loadUi = () => (uiMod ??= Promise.all([import("./dom.js"), import("./icons.js")])
  .then(([dom, icons]) => ({ ...dom, iconEl: icons.iconEl }))
  .catch((err) => { uiMod = null; throw err; }));

let providersMod = null;
const loadProviders = () => (providersMod ??= import("./catalog.js")
  .then(({ OAUTH_PROVIDERS }) => OAUTH_PROVIDERS)
  .catch((err) => { providersMod = null; throw err; }));

const el = (id) => document.getElementById(id);
const download = (design) => downloadOverlayZip(design)
  .catch(() => notice(t("Export failed. Check your connection and try again.")));

const notice = (text) => {
  const target = el("notice");
  if (target) target.textContent = text;
};

const PROVIDER_ICON = {
  twitch: "radio",
  kick: "flame",
  youtube: "play",
  tiktok: "gift",
  spotify: "music",
};

const ACCOUNT_PAIR_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function updateAvatar(user) {
  const avatar = el("avatar-image");
  avatar.onload = null;
  avatar.onerror = null;
  avatar.hidden = true;
  avatar.removeAttribute("src");
  el("avatar-initial").textContent = Array.from(user?.email ?? "?")[0]?.toUpperCase() || "?";

  const identity = user?.identities?.find(({ provider }) => provider === "google");
  const url = URL.parse(identity?.identity_data?.picture ?? identity?.identity_data?.avatar_url ?? "");
  if (!url || url.origin !== "https://lh3.googleusercontent.com" || url.username || url.password) return;

  avatar.onload = () => { avatar.hidden = false; };
  avatar.onerror = () => { avatar.hidden = true; };
  avatar.src = url.href;
}

async function start() {
  notice(t("Checking account service..."));
  const pageUrl = new URL(location.href);
  const redirectTo = pageUrl.origin + pageUrl.pathname;
  const oauthCallback = pageUrl.searchParams.has("code") || pageUrl.searchParams.has("error");
  const pairingKey = "streamerz-google-pair:" + pageUrl.pathname;
  if (oauthCallback) {
    try {
      const pendingPair = sessionStorage.getItem(pairingKey);
      sessionStorage.removeItem(pairingKey);
      if (!pageUrl.searchParams.has("pair") && ACCOUNT_PAIR_ID.test(pendingPair ?? "")) {
        pageUrl.searchParams.set("pair", pendingPair);
        history.replaceState(history.state, "", pageUrl);
      }
    } catch {
      // The browser can disable session storage.
    }
  }
  if (document.querySelector("[data-local-account]")) {
    const config = await getPilotConfig();
    const authHost = URL.parse(config.url ?? "")?.hostname;
    if (!config.enabled || !["localhost", "127.0.0.1", "[::1]"].includes(authHost)) {
      notice("Start the local Supabase stack to test these accounts.");
      return;
    }
  }
  const { config, auth } = await getAuthClient();
  if (config.contact) {
    el("mail").href = "mailto:" + config.contact;
    el("contact").hidden = false;
  }
  if (!config.enabled || !auth) {
    notice(t("Account sign-in is currently closed. Studio, Marketplace, and guides are open now."));
    el("public-tools").hidden = false;
    return;
  }

  const openSignups = Boolean(config.openSignups);
  const googleEnabled = config.googleEnabled === true &&
    (pageUrl.origin === siteOrigin || ["localhost", "127.0.0.1", "[::1]"].includes(pageUrl.hostname));
  const emailLabel = document.querySelector('label[for="email"]');
  if (emailLabel) {
    emailLabel.textContent = openSignups ? t("Email") : t("Invited email");
  }
  if (openSignups) {
    el("signin-title").textContent = t("Sign in or create an account");
    el("signin-description").textContent = t("We email you a code. A new email creates your account.");
  }

  let session = null;
  let generation = 0;
  let interested;
  let codeEmail = "";

  const pairId = pageUrl.searchParams.get("pair");
  const pairing = pairId !== null;
  const pairPath = config.desktopEnabled && ACCOUNT_PAIR_ID.test(pairId ?? "")
    ? "/api/v1/desktop/pair/" + pairId
    : null;
  const approval = el("desktop-approval");
  const approveButton = el("desktop-approve");
  const denyButton = el("desktop-deny");
  el("google-signin-card").hidden = !googleEnabled || (pairing && !pairPath);
  el("account").toggleAttribute("data-pairing", pairing);
  el("pair-back").hidden = !pairing;
  el("device-form").hidden = Boolean(config.desktopEnabled);
  el("desktop-pair-instructions").hidden = !config.desktopEnabled;

  async function showPairing(browserSession) {
    if (!pairPath) {
      notice(t("This device request is unavailable. Start again in Streamerz."));
      return;
    }
    try {
      const device = await apiJson(pairPath, { token: browserSession.access_token });
      if (session?.user.id !== browserSession.user.id) return;
      el("desktop-approval-account").textContent = browserSession.user.email ?? "";
      el("desktop-approval-device").textContent = `${device.device_name} (${device.platform}, ${device.app_version})`;
      el("desktop-approval-phrase").textContent = device.verification_phrase;
      approveButton.disabled = false;
      denyButton.disabled = false;
      approval.hidden = false;
      notice("");
    } catch {
      if (session?.user.id === browserSession.user.id) {
        notice(t("This device request expired or has been used. Start again in Streamerz."));
      }
    }
  }

  async function decidePairing(decision) {
    if (!pairPath || !session) return;
    approveButton.disabled = true;
    denyButton.disabled = true;
    try {
      const { callback_url } = await apiJson(pairPath + "/" + decision, {
        method: "POST",
        token: session.access_token,
        body: {},
      });
      const loopback = new URL(callback_url);
      if (loopback.protocol !== "http:" || loopback.hostname !== "127.0.0.1" ||
          loopback.pathname !== "/callback" || loopback.username || loopback.password) {
        throw new Error("invalid_callback");
      }
      approval.hidden = true;
      notice(decision === "approve" ? t("Returning to Streamerz...") : t("Device request denied."));
      location.replace(loopback.href);
    } catch {
      notice(t("Could not complete the device request. Start again in Streamerz."));
      approval.hidden = true;
    }
  }

  approveButton.onclick = () => decidePairing("approve");
  denyButton.onclick = () => decidePairing("deny");

  const interestBtn = el("interest");
  const hubDialog = el("hub-dialog");

  function openModal(title, contentNodes, actionNodes = []) {
    el("hub-dialog-title").textContent = title;
    el("hub-dialog-body").replaceChildren(...contentNodes);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn-ghost";
    close.setAttribute("command", "close");
    close.setAttribute("commandfor", "hub-dialog");
    close.textContent = t("Close");
    el("hub-dialog-actions").replaceChildren(...actionNodes, close);
    hubDialog.showModal();
  }

  function confirmRemoval(title, path, success, refresh, body) {
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "btn btn-danger";
    confirm.textContent = t("Confirm");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    confirm.onclick = async () => {
      confirm.disabled = true;
      try {
        await apiJson(path, { method: "DELETE", token: session.access_token, body });
        if (confirm.isConnected) hubDialog.close();
        notice(success);
        await refresh();
      } catch {
        status.textContent = t("Could not complete the request. Try again.");
      } finally {
        confirm.disabled = false;
      }
    };
    openModal(title, [status], [confirm]);
  }

  const hubTabs = [...document.querySelectorAll("#hub-tabs button[data-tab]")];
  const hubPanels = [...document.querySelectorAll("[data-panel]")];
  let activeTab = "backups";
  const loadedTabs = new Set();
  const loadingTabs = new Map();

  function forgetTabs() {
    loadedTabs.clear();
    loadingTabs.clear();
  }

  function ensureTab(target) {
    if (!session || loadedTabs.has(target)) return;
    if (loadingTabs.has(target)) return loadingTabs.get(target);
    const loaders = {
      backups: async () => {
        const [, ok] = await Promise.all([syncBackupInterest("GET"), loadBackups()]);
        return ok;
      },
      profile: loadProfile,
      connections: loadConnections,
      devices: loadDevices,
      library: loadLibrary,
      marketplace: loadEntitlements,
    };
    const loader = loaders[target];
    if (!loader) return;
    // A load the account changed under (forgetTabs) no longer counts for the one signed in now.
    const run = loader().catch(() => false).then((ok) => {
      if (loadingTabs.get(target) !== run) return;
      loadingTabs.delete(target);
      if (ok) loadedTabs.add(target);
    });
    loadingTabs.set(target, run);
    return run;
  }

  for (const tab of hubTabs) {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      activeTab = target;
      for (const b of hubTabs) {
        b.setAttribute("aria-pressed", String(b === tab));
      }
      for (const panel of hubPanels) {
        panel.hidden = panel.dataset.panel !== target;
      }
      ensureTab(target);
    });
  }

  async function syncBackupInterest(method) {
    const current = ++generation;
    interestBtn.disabled = true;
    try {
      const value = await apiJson("/api/backup-interest", {
        method,
        token: session.access_token,
      });
      if (typeof value.interested !== "boolean") throw new Error();
      if (generation !== current) return;
      interested = value.interested;
      interestBtn.textContent = interested ? t("Withdraw backup vote") : t("Request cloud backups");
      if (method !== "GET") {
        notice(interested ? t("Backup request recorded.") : t("Backup vote withdrawn."));
      }
    } catch {
      if (generation !== current) return;
      interested = undefined;
      interestBtn.textContent = t("Reload preference");
      notice(t("Could not confirm preference."));
    } finally {
      if (generation === current) interestBtn.disabled = false;
    }
  }

  interestBtn.onclick = () =>
    syncBackupInterest(interested === undefined ? "GET" : interested ? "DELETE" : "PUT");

  async function loadProfile() {
    if (!session) return false;
    try {
      const { profile } = await apiJson("/api/profile", { token: session.access_token });
      if (!profile) return true;
      el("pf-handle").value = profile.handle || "";
      el("pf-name").value = profile.display_name || "";
      el("pf-bio").value = profile.bio || "";
      el("pf-creator").checked = Boolean(profile.creator_enabled);
      const pill = el("handle-pill");
      if (profile.handle) {
        pill.textContent = "@" + profile.handle;
        pill.hidden = false;
      } else {
        pill.hidden = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  el("profile-form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = el("pf-save");
    btn.disabled = true;
    try {
      const { profile } = await apiJson("/api/profile", {
        method: "PUT",
        token: session.access_token,
        body: {
          handle: el("pf-handle").value.trim().toLowerCase(),
          display_name: el("pf-name").value.trim(),
          bio: el("pf-bio").value,
          creator_enabled: el("pf-creator").checked,
        },
      });
      el("handle-pill").textContent = "@" + profile.handle;
      el("handle-pill").hidden = false;
      notice(t("Saved @{name}.", { name: profile.handle }));
    } catch {
      notice(t("Could not save profile. Try again."));
    } finally {
      btn.disabled = false;
    }
  };

  async function loadBackups() {
    if (!session) return false;
    try {
      const { backups, maxSnapshots = 5 } = await apiJson("/api/backups", {
        token: session.access_token,
      });
      const ui = backups.length ? await loadUi() : null;
      el("backup-quota-label").textContent = `${backups.length} / ${maxSnapshots}`;
      const quota = el("backup-quota-fill");
      quota.max = maxSnapshots;
      quota.value = backups.length;
      const list = el("backups-list");
      list.replaceChildren();
      if (!backups.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = t("No snapshots yet.");
        list.appendChild(p);
        return true;
      }
      const { iconButton, listRow, iconEl } = ui;
      for (const snap of backups) {
        const inspectBtn = iconButton("eye", t("Inspect {name}", { name: snap.label }), t("Inspect"));
        inspectBtn.onclick = async () => {
          try {
            const { backup } = await apiJson("/api/backups/" + snap.id, { token: session.access_token });
            const info = document.createElement("p");
            info.className = "field-hint";
            info.textContent = `sha256:${backup.checksum_sha256.slice(0, 16)} (${backup.size_bytes} bytes)`;
            const pre = document.createElement("pre");
            const code = document.createElement("code");
            code.textContent = JSON.stringify(backup.payload, null, 2);
            pre.appendChild(code);

            const dl = document.createElement("button");
            dl.type = "button";
            dl.className = "btn btn-primary";
            dl.append(iconEl("download", 15), document.createTextNode("JSON"));
            dl.onclick = () => {
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(backup.payload, null, 2)], { type: "application/json" }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = snap.label.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") + ".json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 15_000);
            };
            openModal(backup.label, [info, pre], [dl]);
          } catch {
            notice(t("Could not load snapshot."));
          }
        };

        const delBtn = iconButton("trash-2", t("Delete {name}", { name: snap.label }), t("Delete"));
        delBtn.onclick = () => confirmRemoval(t('Delete "{name}"?', { name: snap.label }), "/api/backups/" + snap.id, t("Snapshot deleted."), loadBackups);

        list.append(listRow(snap.label, `${snap.desktop_version} | ${(snap.size_bytes / 1024).toFixed(1)} KB | #${snap.checksum_sha256.slice(0, 8)}`, inspectBtn, delBtn));
      }
      return true;
    } catch {
      return false;
    }
  }

  async function saveBackupPayload(label, payload) {
    try {
      await apiJson("/api/backups", {
        method: "POST",
        token: session.access_token,
        body: { label, desktop_version: "v1.11.0", schema_version: 1, payload },
      });
      notice(t('Saved "{name}".', { name: label }));
      await loadBackups();
      return true;
    } catch (err) {
      if (err?.message === "secret_field_blocked") {
        notice(t('Blocked sensitive field "{name}". Remove secrets first.', { name: err.data?.field }));
      } else if (err?.message === "snapshot_limit_reached") {
        notice(t("Max 5 snapshots reached."));
      } else if (err?.message === "backup_too_large") {
        notice(t("Backup exceeds 100 KB."));
      } else {
        notice(t("Backup failed."));
      }
      return false;
    }
  }

  el("backup-form").onsubmit = async (e) => {
    e.preventDefault();
    const label = el("bk-label").value.trim();
    const fileInput = el("bk-file");
    let payload;
    try {
      payload = JSON.parse(await fileInput.files[0].text());
    } catch {
      notice(t("Choose a valid JSON backup file."));
      return;
    }
    el("bk-submit").disabled = true;
    if (await saveBackupPayload(label, payload)) {
      el("bk-label").value = "";
      fileInput.value = "";
    }
    el("bk-submit").disabled = false;
  };

  el("bk-sample").onclick = async () => {
    el("bk-sample").disabled = true;
    await saveBackupPayload(t("Sample portable snapshot"), {
      format: 1,
      actions: [{ name: "Raid shoutout" }, { name: "Subathon bump" }],
      commands: [{ name: "!sr" }, { name: "!poll" }],
      timers: [{ name: "Discord link" }],
      overlays: ["clock", "alert-box", "now-playing"],
      groups: [t("Main"), "Song requests"],
    });
    el("bk-sample").disabled = false;
  };

  async function loadConnections() {
    if (!session) return false;
    try {
      const [{ connections }, providers, { iconButton, iconEl }] = await Promise.all([
        apiJson("/api/connections", { token: session.access_token }),
        loadProviders(),
        loadUi(),
      ]);
      const byProvider = new Map(connections.map((c) => [`${c.provider}:${c.role}`, c]));
      const grid = el("connections-grid");
      grid.replaceChildren();
      for (const provider of providers) {
        const current = byProvider.get(`${provider.id}:broadcaster`);
        const isConnected = current?.status === "connected";
        const card = document.createElement("article");
        card.className = "card stack-sm";

        const top = document.createElement("div");
        top.className = "card-top";
        const tile = document.createElement("span");
        tile.className = "icon-tile";
        tile.appendChild(iconEl(PROVIDER_ICON[provider.id] || "plug", 18));

        const badge = document.createElement("span");
        badge.className = isConnected ? "badge badge-ok" : "badge";
        badge.textContent = isConnected ? t("Connected") : t("Off");
        top.append(tile, badge);

        const h3 = document.createElement("h3");
        h3.textContent = provider.name;

        const desc = document.createElement("p");
        desc.textContent = isConnected && current.external_name
          ? t("@{name} ({count} scopes)", { name: current.external_name, count: (current.scopes || []).length })
          : t(provider.mode);

        const footer = document.createElement("div");
        footer.className = "card-footer";

        const infoBtn = iconButton("info", t("{name} scopes", { name: provider.name }));
        infoBtn.onclick = () => {
          const p1 = document.createElement("p");
          p1.textContent = t(provider.notes);
          const p2 = document.createElement("p");
          p2.className = "field-hint";
          p2.textContent = t("Scopes: ") + provider.defaultScopes.join(", ");
          openModal(`${provider.name} OAuth`, [p1, p2]);
        };

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        if (!isConnected) {
          toggleBtn.className = "btn btn-ghost";
          toggleBtn.textContent = t("Coming soon");
          toggleBtn.disabled = true;
        } else {
          toggleBtn.className = "btn btn-danger";
          toggleBtn.textContent = t("Disconnect");
          toggleBtn.onclick = async () => {
            toggleBtn.disabled = true;
            try {
              await apiJson(`/api/connections/${provider.id}?role=broadcaster`, {
                method: "DELETE",
                token: session.access_token,
              });
              notice(t("Disconnected {name}.", { name: provider.name }));
              await loadConnections();
            } catch {
              notice(t("Could not update {name}.", { name: provider.name }));
            } finally {
              toggleBtn.disabled = false;
            }
          };
        }

        footer.append(infoBtn, toggleBtn);
        card.append(top, h3, desc, footer);
        grid.appendChild(card);
      }
      return true;
    } catch {
      return false;
    }
  }

  async function loadDevices() {
    if (!session) return false;
    try {
      const { devices } = await apiJson("/api/devices", { token: session.access_token });
      const ui = devices.length ? await loadUi() : null;
      const list = el("devices-list");
      list.replaceChildren();
      if (!devices.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = config.desktopEnabled
          ? t("Sign in from the Streamerz desktop app to pair a device.")
          : t("No paired devices.");
        list.appendChild(p);
        return true;
      }
      const { listRow } = ui;
      for (const dev of devices) {
        const actions = document.createElement("div");
        if (dev.revoked_at) {
          const badge = document.createElement("span");
          badge.className = "badge";
          badge.textContent = t("Revoked");
          actions.appendChild(badge);
        } else {
          const revokeBtn = document.createElement("button");
          revokeBtn.type = "button";
          revokeBtn.className = "btn btn-danger";
          revokeBtn.textContent = t("Revoke");
          revokeBtn.onclick = () => confirmRemoval(t('Revoke "{name}"?', { name: dev.device_name }), "/api/devices/" + dev.id, t('Revoked "{name}".', { name: dev.device_name }), loadDevices);
          actions.appendChild(revokeBtn);
        }
        list.append(listRow(dev.device_name, `${dev.platform} | ${dev.app_version} | ${dev.pairing_fingerprint}`, actions));
      }
      return true;
    } catch {
      return false;
    }
  }

  el("device-form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = el("dv-submit");
    btn.disabled = true;
    try {
      const res = await apiJson("/api/devices/pair", {
        method: "POST",
        token: session.access_token,
        body: {
          device_name: el("dv-name").value.trim(),
          platform: el("dv-platform").value,
          app_version: el("dv-version").value.trim(),
        },
      });
      el("dv-name").value = "";
      notice(t("Paired {name}.", { name: res.pairing_fingerprint }));
      await loadDevices();
    } catch {
      notice(t("Pairing failed."));
    } finally {
      btn.disabled = false;
    }
  };

  async function loadLibrary() {
    if (!session) return false;
    try {
      const { designs } = await apiJson("/api/designs", { token: session.access_token });
      const ui = designs.length ? await loadUi() : null;
      const list = el("library-list");
      list.replaceChildren();
      if (!designs.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = t("No saved overlays yet.");
        list.appendChild(p);
        return true;
      }
      const { iconButton, iconEl } = ui;
      for (const item of designs) {
        const row = document.createElement("div");
        row.className = "card stack-sm";

        const head = document.createElement("div");
        head.className = "showcase-chrome";
        const titleWrap = document.createElement("div");
        titleWrap.className = "btn-row";
        const strong = document.createElement("strong");
        strong.textContent = item.title;
        const badge = document.createElement("span");
        badge.className = item.owned ? "badge badge-accent" : "badge badge-ok";
        badge.textContent = item.owned ? t("Owned") : t("Shared");
        titleWrap.append(strong, badge);

        const actions = document.createElement("div");
        actions.className = "btn-row";
        const dlBtn = iconButton("download", t("Download {name}", { name: item.title }), t("Download .streamerz"));
        dlBtn.onclick = () => download(item);
        actions.appendChild(dlBtn);

        if (item.owned) {
          const delBtn = iconButton("trash-2", t("Delete {name}", { name: item.title }), t("Delete"));
          delBtn.onclick = () => confirmRemoval(t('Delete "{name}"?', { name: item.title }), "/api/designs/" + item.id, t('Deleted "{name}".', { name: item.title }), loadLibrary);
          actions.appendChild(delBtn);
        }
        head.append(titleWrap, actions);
        row.appendChild(head);

        if (item.owned) {
          const grantForm = document.createElement("form");
          grantForm.className = "btn-row";
          const recInput = document.createElement("input");
          recInput.type = "text";
          recInput.placeholder = t("@handle or UUID");
          recInput.setAttribute("aria-label", t("Recipient"));
          recInput.style.maxInlineSize = "16rem";
          recInput.required = true;
          const grantBtn = document.createElement("button");
          grantBtn.type = "submit";
          grantBtn.className = "btn";
          grantBtn.append(iconEl("share-2", 14), document.createTextNode(t("Grant")));
          grantForm.onsubmit = async (ev) => {
            ev.preventDefault();
            grantBtn.disabled = true;
            try {
              await apiJson(`/api/designs/${item.id}/grants`, {
                method: "PUT",
                token: session.access_token,
                body: { recipient: recInput.value.trim() },
              });
              recInput.value = "";
              notice(t("Access granted."));
              await loadLibrary();
            } catch (err) {
              notice(err?.message === "recipient_not_found" ? t("Account not found.") : t("Grant failed."));
            } finally {
              grantBtn.disabled = false;
            }
          };
          grantForm.append(recInput, grantBtn);
          row.appendChild(grantForm);

          if (item.recipients?.length) {
            const recRow = document.createElement("div");
            recRow.className = "btn-row";
            for (const uid of item.recipients) {
              const rev = document.createElement("button");
              rev.type = "button";
              rev.className = "btn btn-ghost";
              rev.textContent = t("Revoke {name}", { name: uid.slice(0, 8) });
              rev.onclick = () => confirmRemoval(t("Revoke access?"), `/api/designs/${item.id}/grants`,
                t("Grant revoked."), loadLibrary, { recipient: uid });
              recRow.appendChild(rev);
            }
            row.appendChild(recRow);
          }
        }
        list.appendChild(row);
      }
      return true;
    } catch {
      return false;
    }
  }

  async function loadEntitlements() {
    if (!session) return false;
    try {
      const { published = [], unlocked = [] } = await apiJson("/api/entitlements", {
        token: session.access_token,
      });
      const ui = published.length || unlocked.length ? await loadUi() : null;

      const pubList = el("published-list");
      pubList.replaceChildren();
      if (!published.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = t("None published.");
        pubList.appendChild(p);
      } else {
        for (const item of published) {
          const grantBtn = ui.iconButton("share-2", t("Grant {name}", { name: item.title }), t("Grant user"));
          grantBtn.onclick = () => {
            const form = document.createElement("form");
            form.className = "field-grid";
            const inp = document.createElement("input");
            inp.type = "text";
            inp.required = true;
            inp.placeholder = t("@bob_live or UUID");
            inp.setAttribute("aria-label", t("Recipient"));
            const sub = document.createElement("button");
            sub.type = "submit";
            sub.className = "btn btn-primary";
            sub.textContent = t("Grant unlock");
            const status = document.createElement("p");
            status.setAttribute("role", "status");
            form.append(inp, sub, status);
            form.onsubmit = async (ev) => {
              ev.preventDefault();
              sub.disabled = true;
              try {
                await apiJson(`/api/marketplace/${item.id}/grants`, {
                  method: "PUT",
                  token: session.access_token,
                  body: { recipient: inp.value.trim() },
                });
                hubDialog.close();
                notice(t("Unlocked for {name}.", { name: inp.value.trim() }));
                await loadEntitlements();
              } catch (error) {
                status.textContent = error.message === "recipient_not_found" ?
                  t("Account not found.") : t("Could not grant access. Try again.");
              } finally {
                sub.disabled = false;
              }
            };
            openModal(t('Grant "{name}"', { name: item.title }), [form]);
          };

          const delBtn = ui.iconButton("trash-2", t("Delete {name}", { name: item.title }), t("Delete"));
          delBtn.onclick = () => confirmRemoval(t('Remove "{name}" from Marketplace?', { name: item.title }), "/api/marketplace/" + item.id, t("Listing removed."), loadEntitlements);

          pubList.append(ui.listRow(`${item.title} (${formatMoney(item.price_cents, item.currency, document.documentElement.lang)})`, `/${item.slug} | v${item.version}`, grantBtn, delBtn));
        }
      }

      const unlList = el("unlocked-list");
      unlList.replaceChildren();
      if (!unlocked.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = t("No unlocked packs yet.");
        unlList.appendChild(p);
      } else {
        for (const item of unlocked) {
          const access = item.grant_type === "creator_grant" ? "Creator grant" : "Free claim";
          if (item.template_kind === "pack") {
            unlList.append(ui.listRow(item.title, `v${item.version} | ${access} | ${t("Open My packs in Streamerz.")}`));
            continue;
          }
          const dl = ui.iconButton("download", t("Download {name}", { name: item.title }), t("Download .streamerz"));
          dl.onclick = () =>
            download({
              id: item.id,
              template_kind: item.template_kind,
              title: item.title,
              config: item.config || {},
            });
          unlList.append(ui.listRow(item.title, `v${item.version} | ${access}`, dl));
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  async function refreshAll() {
    if (!session) return;
    forgetTabs();
    await Promise.all([
      ensureTab("profile"),
      activeTab === "profile" ? null : ensureTab(activeTab),
    ]);
  }

  el("copy-id-btn").onclick = async () => {
    if (!session?.user?.id) return;
    try {
      await navigator.clipboard.writeText(session.user.id);
      notice(t("Copied account UUID."));
    } catch {}
  };

  let callbackFailed = false;
  if (oauthCallback) {
    const { error } = await auth.initialize();
    callbackFailed = Boolean(error) || pageUrl.searchParams.has("error") ||
      new URL(location.href).searchParams.has("code");
    if (callbackFailed) {
      for (const key of ["code", "error", "error_code", "error_description", "sb_flow_id"]) {
        pageUrl.searchParams.delete(key);
      }
      history.replaceState(history.state, "", pageUrl);
    }
  }

  auth.onAuthStateChange((_event, next) => {
    const sameAccount = session && session.user.id === next?.user.id;
    if (session && !sameAccount) {
      el("account").hidden = true;
      approval.hidden = true;
      location.reload();
      return;
    }
    session = next;
    el("signin").hidden = Boolean(next);
    el("account").hidden = !next;
    if (sameAccount) return;
    approval.hidden = true;
    generation++;
    el("identity").textContent = next?.user.email ?? "";
    el("user-id-display").textContent = next?.user.id ?? "";
    updateAvatar(next?.user);
    window.dispatchEvent(new CustomEvent("streamerz:account", { detail: next?.user ?? null }));
    if (next) {
      notice("");
      el("code").value = "";
      el("code-form").hidden = true;
      interested = undefined;
      if (pairing) showPairing(next);
      else refreshAll();
    } else {
      forgetTabs();
      notice(callbackFailed ? t("Google sign-in was not completed. Try again.") :
        pairing ? t("Sign in to connect Streamerz.") : "");
      callbackFailed = false;
    }
  });

  async function submitAuth(button, operation, failure) {
    if (button) button.disabled = true;
    try {
      const res = await operation();
      if (res?.error) throw res.error;
      return true;
    } catch (error) {
      notice(["otp_disabled", "signup_disabled"].includes(error?.code)
        ? t("No Streamerz account uses this email yet.")
        : failure);
      return false;
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function sendCode(email, button) {
    if (
      await submitAuth(
        button,
        () => auth.signInWithOtp({ email, options: { shouldCreateUser: openSignups, emailRedirectTo: redirectTo } }),
        t("Could not send code."),
      )
    ) {
      codeEmail = email;
      el("email-form").hidden = true;
      el("signin-description").hidden = true;
      el("code-recipient").textContent = t("Code sent to {email}.", { email });
      el("code").value = "";
      el("code-form").hidden = false;
      el("code").focus();
      notice("");
    }
  }

  el("email-form").onsubmit = (event) => {
    event.preventDefault();
    sendCode(el("email").value.trim(), event.submitter);
  };
  el("resend-code").onclick = (event) => sendCode(codeEmail, event.currentTarget);
  el("change-email").onclick = () => {
    codeEmail = "";
    el("code-form").hidden = true;
    el("email-form").hidden = false;
    el("signin-description").hidden = false;
    el("email").focus();
    notice("");
  };

  el("code-form").onsubmit = (event) => {
    event.preventDefault();
    submitAuth(
      event.submitter,
      () => auth.verifyOtp({ email: codeEmail, token: el("code").value.trim(), type: "email" }),
      t("Invalid code."),
    );
  };

  el("google").onclick = (event) => {
    if (!googleEnabled || (pairing && !pairPath)) return;
    submitAuth(
      event.currentTarget,
      async () => {
        if (pairPath) {
          sessionStorage.setItem(pairingKey, pairId);
        } else {
          try { sessionStorage.removeItem(pairingKey); } catch {}
        }
        return auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
      },
      t("Google sign-in unavailable."),
    );
  };

  el("signout").onclick = (event) =>
    submitAuth(event.currentTarget, () => auth.signOut({ scope: "local" }), t("Sign out failed."));
}

start().catch(() => notice(t("Account service unavailable.")));
