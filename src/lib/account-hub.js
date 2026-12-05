import { release } from "./release.js";
import { iconButton, listRow } from "./dom.js";
import { OAUTH_PROVIDERS } from "./catalog.js";
import { apiJson, downloadOverlayZip, formatMoney, getAuthClient } from "./client-api.js";
import { iconEl } from "./icons.js";

const el = (id) => document.getElementById(id);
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

async function start() {
  const { config, auth } = await getAuthClient();
  if (config.contact) {
    el("mail").href = "mailto:" + config.contact;
    el("contact").hidden = false;
  }
  if (!config.enabled || !auth) {
    notice("Account sign-in is currently closed. Studio, Marketplace, and guides are open now.");
    el("public-tools").hidden = false;
    return;
  }

  const openSignups = Boolean(config.openSignups);
  el("device-form").hidden = config.desktopEnabled === true;
  const emailLabel = document.querySelector('label[for="email"]');
  if (emailLabel) {
    emailLabel.textContent = openSignups ? "Email" : "Invited email";
  }

  let session = null;
  let generation = 0;
  let interested;
  let codeEmail = "";

  const pairId = new URLSearchParams(location.search).get("pair");
  const pairing = pairId !== null;
  const pairPath = config.desktopEnabled && ACCOUNT_PAIR_ID.test(pairId ?? "")
    ? "/api/v1/desktop/pair/" + pairId
    : null;
  const approval = el("desktop-approval");
  const approveButton = el("desktop-approve");
  const denyButton = el("desktop-deny");
  el("google-signin-card").hidden = pairing;
  el("device-form").hidden = Boolean(config.desktopEnabled);
  el("desktop-pair-instructions").hidden = !config.desktopEnabled;

  async function showPairing(browserSession) {
    if (!pairPath) {
      notice("This device request is unavailable. Start again in Streamerz.");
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
      notice("Connect your Streamerz device.");
    } catch {
      if (session?.user.id === browserSession.user.id) {
        notice("This device request expired or has been used. Start again in Streamerz.");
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
      notice(decision === "approve" ? "Returning to Streamerz..." : "Device request denied.");
      location.replace(loopback.href);
    } catch {
      notice("Could not complete the device request. Start again in Streamerz.");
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
    close.textContent = "Close";
    el("hub-dialog-actions").replaceChildren(...actionNodes, close);
    hubDialog.showModal();
  }

  function confirmRemoval(title, path, success, refresh, body) {
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "btn btn-danger";
    confirm.textContent = "Confirm";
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
        status.textContent = "Could not complete the request. Try again.";
      } finally {
        confirm.disabled = false;
      }
    };
    openModal(title, [status], [confirm]);
  }

  for (const tab of document.querySelectorAll("#hub-tabs button[data-tab]")) {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      for (const b of document.querySelectorAll("#hub-tabs button[data-tab]")) {
        b.setAttribute("aria-pressed", String(b === tab));
      }
      for (const panel of document.querySelectorAll("[data-panel]")) {
        panel.hidden = panel.dataset.panel !== target;
      }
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
      interestBtn.textContent = interested ? "Withdraw backup vote" : "Request cloud backups";
      if (method !== "GET") {
        notice(interested ? "Backup request recorded." : "Backup vote withdrawn.");
      }
    } catch {
      if (generation !== current) return;
      interested = undefined;
      interestBtn.textContent = "Reload preference";
      notice("Could not confirm preference.");
    } finally {
      if (generation === current) interestBtn.disabled = false;
    }
  }

  interestBtn.onclick = () =>
    syncBackupInterest(interested === undefined ? "GET" : interested ? "DELETE" : "PUT");

  async function loadProfile() {
    try {
      const { profile } = await apiJson("/api/profile", { token: session.access_token });
      if (!profile) return;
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
    } catch {}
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
      notice("Saved @" + profile.handle + ".");
    } catch {
      notice("Handle must be 3 to 30 lowercase letters, numbers, _ or -.");
    } finally {
      btn.disabled = false;
    }
  };

  async function loadBackups() {
    try {
      const { backups, maxSnapshots = 5 } = await apiJson("/api/backups", {
        token: session.access_token,
      });
      el("backup-quota-label").textContent = `${backups.length} / ${maxSnapshots}`;
      const quota = el("backup-quota-fill");
      quota.max = maxSnapshots;
      quota.value = backups.length;
      const list = el("backups-list");
      list.replaceChildren();
      if (!backups.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "No snapshots yet.";
        list.appendChild(p);
        return;
      }
      for (const snap of backups) {
        const inspectBtn = iconButton("eye", "Inspect " + snap.label, "Inspect");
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
            notice("Could not load snapshot.");
          }
        };

        const delBtn = iconButton("trash-2", "Delete " + snap.label, "Delete");
        delBtn.onclick = () => confirmRemoval(`Delete "${snap.label}"?`, "/api/backups/" + snap.id, "Snapshot deleted.", loadBackups);

        list.append(listRow(snap.label, `${snap.desktop_version} | ${(snap.size_bytes / 1024).toFixed(1)} KB | #${snap.checksum_sha256.slice(0, 8)}`, inspectBtn, delBtn));
      }
    } catch {}
  }

  async function saveBackupPayload(label, payload) {
    try {
      await apiJson("/api/backups", {
        method: "POST",
        token: session.access_token,
        body: { label, desktop_version: release, schema_version: 1, payload },
      });
      notice(`Saved "${label}".`);
      await loadBackups();
    } catch (err) {
      if (err?.message === "secret_field_blocked") {
        notice(`Blocked sensitive field "${err.data?.field}". Remove secrets first.`);
      } else if (err?.message === "snapshot_limit_reached") {
        notice("Max 5 snapshots reached.");
      } else if (err?.message === "backup_too_large") {
        notice("Backup exceeds 100 KB.");
      } else {
        notice("Backup failed.");
      }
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
      notice("Choose a valid JSON backup file.");
      return;
    }
    el("bk-submit").disabled = true;
    await saveBackupPayload(label, payload);
    el("bk-label").value = "";
    fileInput.value = "";
    el("bk-submit").disabled = false;
  };

  el("bk-sample").onclick = async () => {
    el("bk-sample").disabled = true;
    await saveBackupPayload("Sample portable snapshot", {
      format: 1,
      actions: [{ name: "Raid shoutout" }, { name: "Subathon bump" }],
      commands: [{ name: "!sr" }, { name: "!poll" }],
      timers: [{ name: "Discord link" }],
      overlays: ["clock", "alert-box", "now-playing"],
      groups: ["Main", "Song requests"],
    });
    el("bk-sample").disabled = false;
  };

  async function loadConnections() {
    try {
      const { connections } = await apiJson("/api/connections", { token: session.access_token });
      const byProvider = new Map(connections.map((c) => [`${c.provider}:${c.role}`, c]));
      const grid = el("connections-grid");
      grid.replaceChildren();
      for (const provider of OAUTH_PROVIDERS) {
        const current = byProvider.get(`${provider.id}:broadcaster`);
        const isConnected = current?.status === "connected";
        const card = document.createElement("article");
        card.className = "liquid-card stack-sm";

        const top = document.createElement("div");
        top.className = "card-top";
        const tile = document.createElement("span");
        tile.className = "icon-tile";
        tile.appendChild(iconEl(PROVIDER_ICON[provider.id] || "plug", 18));

        const badge = document.createElement("span");
        badge.className = isConnected ? "badge badge-ok" : "badge";
        badge.textContent = isConnected ? "Connected" : "Off";
        top.append(tile, badge);

        const h3 = document.createElement("h3");
        h3.textContent = provider.name;

        const desc = document.createElement("p");
        desc.textContent = isConnected && current.external_name
          ? `@${current.external_name} (${(current.scopes || []).length} scopes)`
          : provider.mode;

        const footer = document.createElement("div");
        footer.className = "card-footer";

        const infoBtn = iconButton("shield-check", `${provider.name} scopes`, "Scopes & production gate");
        infoBtn.onclick = () => {
          const p1 = document.createElement("p");
          p1.textContent = provider.notes;
          const p2 = document.createElement("p");
          p2.className = "field-hint";
          p2.textContent = "Scopes: " + provider.defaultScopes.join(", ");
          const p3 = document.createElement("p");
          p3.className = "field-hint";
          p3.textContent = "Prod gate: " + provider.productionGate;
          openModal(`${provider.name} OAuth`, [p1, p2, p3]);
        };

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        if (!isConnected) {
          toggleBtn.className = "btn btn-ghost";
          toggleBtn.textContent = "Coming soon";
          toggleBtn.disabled = true;
        } else {
          toggleBtn.className = "btn btn-danger";
          toggleBtn.textContent = "Disconnect";
          toggleBtn.onclick = async () => {
            toggleBtn.disabled = true;
            try {
              await apiJson(`/api/connections/${provider.id}?role=broadcaster`, {
                method: "DELETE",
                token: session.access_token,
              });
              notice(`Disconnected ${provider.name}.`);
              await loadConnections();
            } catch {
              notice(`Could not update ${provider.name}.`);
            } finally {
              toggleBtn.disabled = false;
            }
          };
        }

        footer.append(infoBtn, toggleBtn);
        card.append(top, h3, desc, footer);
        grid.appendChild(card);
      }
    } catch {}
  }

  async function loadDevices() {
    try {
      const { devices } = await apiJson("/api/devices", { token: session.access_token });
      const list = el("devices-list");
      list.replaceChildren();
      if (!devices.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = config.desktopEnabled
          ? "Sign in from the Streamerz desktop app to pair a device."
          : "No paired devices.";
        list.appendChild(p);
        return;
      }
      for (const dev of devices) {
        const actions = document.createElement("div");
        if (dev.revoked_at) {
          const badge = document.createElement("span");
          badge.className = "badge";
          badge.textContent = "Revoked";
          actions.appendChild(badge);
        } else {
          const revokeBtn = document.createElement("button");
          revokeBtn.type = "button";
          revokeBtn.className = "btn btn-danger";
          revokeBtn.textContent = "Revoke";
          revokeBtn.onclick = () => confirmRemoval(`Revoke "${dev.device_name}"?`, "/api/devices/" + dev.id, `Revoked "${dev.device_name}".`, loadDevices);
          actions.appendChild(revokeBtn);
        }
        list.append(listRow(dev.device_name, `${dev.platform} | ${dev.app_version} | ${dev.pairing_fingerprint}`, actions));
      }
    } catch {}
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
      notice(`Paired ${res.pairing_fingerprint}.`);
      await loadDevices();
    } catch {
      notice("Pairing failed.");
    } finally {
      btn.disabled = false;
    }
  };

  async function loadLibrary() {
    try {
      const { designs } = await apiJson("/api/designs", { token: session.access_token });
      const list = el("library-list");
      list.replaceChildren();
      if (!designs.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "No saved overlays yet.";
        list.appendChild(p);
        return;
      }
      for (const item of designs) {
        const row = document.createElement("div");
        row.className = "liquid-card stack-sm";

        const head = document.createElement("div");
        head.className = "showcase-chrome";
        const titleWrap = document.createElement("div");
        titleWrap.className = "btn-row";
        const strong = document.createElement("strong");
        strong.textContent = item.title;
        const badge = document.createElement("span");
        badge.className = item.owned ? "badge badge-accent" : "badge badge-ok";
        badge.textContent = item.owned ? "Owned" : "Shared";
        titleWrap.append(strong, badge);

        const actions = document.createElement("div");
        actions.className = "btn-row";
        const dlBtn = iconButton("download", "Download " + item.title, "Download .streamerz");
        dlBtn.onclick = () => downloadOverlayZip(item);
        actions.appendChild(dlBtn);

        if (item.owned) {
          const delBtn = iconButton("trash-2", "Delete " + item.title, "Delete");
          delBtn.onclick = () => confirmRemoval(`Delete "${item.title}"?`, "/api/designs/" + item.id, `Deleted "${item.title}".`, loadLibrary);
          actions.appendChild(delBtn);
        }
        head.append(titleWrap, actions);
        row.appendChild(head);

        if (item.owned) {
          const grantForm = document.createElement("form");
          grantForm.className = "btn-row";
          const recInput = document.createElement("input");
          recInput.type = "text";
          recInput.placeholder = "@handle or UUID";
          recInput.style.maxInlineSize = "16rem";
          recInput.required = true;
          const grantBtn = document.createElement("button");
          grantBtn.type = "submit";
          grantBtn.className = "btn";
          grantBtn.append(iconEl("share-2", 14), document.createTextNode("Grant"));
          grantForm.onsubmit = async (ev) => {
            ev.preventDefault();
            try {
              await apiJson(`/api/designs/${item.id}/grants`, {
                method: "PUT",
                token: session.access_token,
                body: { recipient: recInput.value.trim() },
              });
              recInput.value = "";
              notice("Access granted.");
              await loadLibrary();
            } catch (err) {
              notice(err?.message === "recipient_not_found" ? "Account not found." : "Grant failed.");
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
              rev.textContent = `Revoke ${uid.slice(0, 8)}`;
              rev.onclick = () => confirmRemoval("Revoke access?", `/api/designs/${item.id}/grants`,
                "Grant revoked.", loadLibrary, { recipient: uid });
              recRow.appendChild(rev);
            }
            row.appendChild(recRow);
          }
        }
        list.appendChild(row);
      }
    } catch {}
  }

  async function loadEntitlements() {
    try {
      const { published = [], unlocked = [] } = await apiJson("/api/entitlements", {
        token: session.access_token,
      });

      const pubList = el("published-list");
      pubList.replaceChildren();
      if (!published.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "None published.";
        pubList.appendChild(p);
      } else {
        for (const item of published) {
          const grantBtn = iconButton("share-2", "Grant " + item.title, "Grant user");
          grantBtn.onclick = () => {
            const form = document.createElement("form");
            form.className = "field-grid";
            const inp = document.createElement("input");
            inp.type = "text";
            inp.required = true;
            inp.placeholder = "@bob_live or UUID";
            const sub = document.createElement("button");
            sub.type = "submit";
            sub.className = "btn btn-primary";
            sub.textContent = "Grant unlock";
            form.append(inp, sub);
            form.onsubmit = async (ev) => {
              ev.preventDefault();
              try {
                await apiJson(`/api/marketplace/${item.id}/grants`, {
                  method: "PUT",
                  token: session.access_token,
                  body: { recipient: inp.value.trim() },
                });
                hubDialog.close();
                notice("Unlocked for " + inp.value.trim() + ".");
                await loadEntitlements();
              } catch {
                notice("Account not found.");
              }
            };
            openModal(`Grant "${item.title}"`, [form]);
          };

          const delBtn = iconButton("trash-2", "Delete " + item.title, "Delete");
          delBtn.onclick = () => confirmRemoval(`Remove "${item.title}" from Marketplace?`, "/api/marketplace/" + item.id, "Listing removed.", loadEntitlements);

          pubList.append(listRow(`${item.title} (${formatMoney(item.price_cents, item.currency)})`, `/${item.slug} | v${item.version}`, grantBtn, delBtn));
        }
      }

      const unlList = el("unlocked-list");
      unlList.replaceChildren();
      if (!unlocked.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "No unlocked packs yet.";
        unlList.appendChild(p);
      } else {
        for (const item of unlocked) {
          const access = item.grant_type === "creator_grant" ? "Creator grant" : "Free claim";
          if (item.template_kind === "pack") {
            unlList.append(listRow(item.title, `v${item.version} | ${access} | Open My packs in Streamerz.`));
            continue;
          }
          const dl = iconButton("download", "Download " + item.title, "Download .streamerz");
          dl.onclick = () =>
            downloadOverlayZip({
              id: item.id,
              template_kind: item.template_kind,
              title: item.title,
              config: item.config || {},
            });
          unlList.append(listRow(item.title, `v${item.version} | ${access}`, dl));
        }
      }
    } catch {}
  }

  async function refreshAll() {
    if (!session) return;
    await Promise.all([
      syncBackupInterest("GET"),
      loadProfile(),
      loadBackups(),
      loadConnections(),
      loadDevices(),
      loadLibrary(),
      loadEntitlements(),
    ]);
  }

  el("copy-id-btn").onclick = async () => {
    if (!session?.user?.id) return;
    try {
      await navigator.clipboard.writeText(session.user.id);
      notice("Copied account UUID.");
    } catch {}
  };

  auth.onAuthStateChange((_event, next) => {
    const sameAccount = session && session.user.id === next?.user.id;
    session = next;
    el("signin").hidden = Boolean(next);
    el("account").hidden = !next || pairing;
    el("signout").hidden = !next;
    if (sameAccount) return;
    approval.hidden = true;
    generation++;
    el("identity").textContent = next?.user.email ?? "";
    el("user-id-display").textContent = next?.user.id ?? "";
    if (next) {
      notice("Signed in.");
      el("code").value = "";
      el("code-form").hidden = true;
      interested = undefined;
      if (pairing) showPairing(next);
      else refreshAll();
    } else {
      notice(pairing ? "Sign in with an email code to connect Streamerz." : "Sign in with email or Google.");
    }
  });

  async function submitAuth(button, operation, failure) {
    if (button) button.disabled = true;
    try {
      const res = await operation();
      if (res?.error) throw new Error();
      return true;
    } catch {
      notice(failure);
      return false;
    } finally {
      if (button) button.disabled = false;
    }
  }

  el("email-form").onsubmit = async (event) => {
    event.preventDefault();
    const email = el("email").value.trim();
    if (
      await submitAuth(
        event.submitter,
        () =>
          auth.signInWithOtp({
            email,
            options: {
              shouldCreateUser: openSignups,
              emailRedirectTo: location.origin + location.pathname,
            },
          }),
        "Could not send code.",
      )
    ) {
      codeEmail = email;
      el("code-form").hidden = false;
      el("code").focus();
      notice(pairing ? "Enter the verification code from your email here." : "Check your email for a sign-in link or verification code.");
    }
  };

  el("code-form").onsubmit = (event) => {
    event.preventDefault();
    submitAuth(
      event.submitter,
      () => auth.verifyOtp({ email: codeEmail, token: el("code").value.trim(), type: "email" }),
      "Invalid code.",
    );
  };

  el("google").onclick = (event) =>
    submitAuth(
      event.currentTarget,
      () => auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } }),
      "Google sign-in unavailable.",
    );

  el("signout").onclick = (event) =>
    submitAuth(event.currentTarget, () => auth.signOut({ scope: "local" }), "Sign out failed.");
}

start().catch(() => notice("Account service unavailable."));
