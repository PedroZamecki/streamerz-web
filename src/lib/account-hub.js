import { apiJson, downloadOverlayZip, getAuthClient, getPilotConfig } from "./client-api.js";
import { siteOrigin } from "./site.js";
import { t } from "./words.js";

let uiMod = null;
const loadUi = () => (uiMod ??= Promise.all([import("./dom.js"), import("./icons.js")])
  .then(([dom, icons]) => ({ ...dom, iconEl: icons.iconEl }))
  .catch((err) => { uiMod = null; throw err; }));

const el = (id) => document.getElementById(id);
const download = (design) => downloadOverlayZip(design)
  .catch(() => notice(t("Export failed. Check your connection and try again.")));

const notice = (text) => {
  const target = el("notice");
  if (target) target.textContent = text;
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
    notice(t("Accounts are closed for now. The overlays and the guides are open."));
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

  const hubDialog = el("hub-dialog");

  /** Asks before something is gone for good. `verb` is what its button says. */
  function confirmRemoval({ title, text, verb, path, done, refresh }) {
    el("hub-dialog-title").textContent = title;
    const body = document.createElement("p");
    body.textContent = text;
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    el("hub-dialog-body").replaceChildren(body, status);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn";
    cancel.setAttribute("command", "close");
    cancel.setAttribute("commandfor", "hub-dialog");
    cancel.textContent = t("Cancel");
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "btn btn-danger";
    confirm.textContent = verb;
    confirm.onclick = async () => {
      confirm.disabled = true;
      try {
        await apiJson(path, { method: "DELETE", token: session.access_token });
        if (confirm.isConnected) hubDialog.close();
        notice(done);
        await refresh();
      } catch {
        status.textContent = t("Could not complete the request. Try again.");
      } finally {
        confirm.disabled = false;
      }
    };
    el("hub-dialog-actions").replaceChildren(cancel, confirm);
    hubDialog.showModal();
  }

  const when = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: "medium", timeStyle: "short" });
  const shown = (iso) => (iso ? when.format(new Date(iso)) : "");
  const facts = (...parts) => parts.filter(Boolean).join(", ");

  function textButton(ui, icon, label, name, run, danger = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = danger ? "btn btn-danger" : "btn";
    button.setAttribute("aria-label", `${label}: ${name}`);
    button.append(ui.iconEl(icon, 15), document.createTextNode(label));
    button.onclick = run;
    return button;
  }

  /** Fills a card's list. While it can't be read, the card says so and offers to try again. */
  async function fill(id, empty, read) {
    const list = el(id), account = session?.user.id;
    if (!account) return;
    const say = (text, ...more) => {
      const line = document.createElement("p");
      line.className = "muted";
      line.textContent = text;
      list.replaceChildren(line, ...more);
    };
    if (!list.childElementCount) say(t("Loading..."));
    try {
      const [ui, rows] = await Promise.all([loadUi(), read()]);
      if (session?.user.id !== account) return;
      if (rows.length) list.replaceChildren(...rows.map((row) => row(ui)));
      else say(empty);
    } catch {
      if (session?.user.id !== account) return;
      const again = document.createElement("button");
      again.type = "button";
      again.className = "btn";
      again.textContent = t("Try again");
      again.onclick = () => fill(id, empty, read);
      say(t("Could not load this. Check your connection."), again);
    }
  }

  // What the website doesn't show is sent back as it was.
  let profile = null;
  function showProfile(next) {
    profile = next;
    el("pf-handle").value = next?.handle ?? "";
    el("pf-name").value = next?.display_name ?? "";
    el("handle-pill").textContent = next?.handle ? "@" + next.handle : "";
    el("handle-pill").hidden = !next?.handle;
  }
  async function loadProfile() {
    const save = el("pf-save");
    save.disabled = true;
    try {
      const data = await apiJson("/api/profile", { token: session.access_token });
      showProfile(data.profile);
      save.disabled = false;
    } catch {
      notice(t("Could not load your profile. Reload the page to try again."));
    }
  }

  el("profile-form").onsubmit = async (event) => {
    event.preventDefault();
    const save = el("pf-save");
    save.disabled = true;
    try {
      const data = await apiJson("/api/profile", {
        method: "PUT",
        token: session.access_token,
        body: {
          handle: el("pf-handle").value.trim().toLowerCase(),
          display_name: el("pf-name").value.trim(),
          bio: profile?.bio ?? "",
          creator_enabled: Boolean(profile?.creator_enabled),
        },
      });
      showProfile(data.profile);
      notice(t("Profile saved."));
    } catch {
      notice(t("Could not save your profile. That handle may be taken."));
    } finally {
      save.disabled = false;
    }
  };

  const SYSTEMS = { linux: "Linux", windows: "Windows" };
  const loadDevices = () => fill("devices-list", t("No computers yet."), async () => {
    const { devices } = await apiJson("/api/devices", { token: session.access_token });
    return devices.filter((device) => !device.revoked_at).map((device) => (ui) => ui.listRow(
      device.device_name,
      facts(SYSTEMS[device.platform] ?? device.platform, `Streamerz ${device.app_version}`,
        device.last_seen_at && t("last used {date}", { date: shown(device.last_seen_at) })),
      textButton(ui, "log-out", t("Sign out"), device.device_name, () => confirmRemoval({
        title: t('Sign out "{name}"?', { name: device.device_name }),
        text: t("Streamerz on that computer leaves your account. Its settings stay as they are."),
        verb: t("Sign out"), path: "/api/devices/" + device.id, done: t("Signed out {name}.", { name: device.device_name }), refresh: loadDevices,
      })),
    ));
  });

  async function saveBackup({ id, label }) {
    try {
      const { backup } = await apiJson("/api/backups/" + id, { token: session.access_token });
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup.payload, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = (label.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "backup") + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch {
      notice(t("Could not download the backup. Try again."));
    }
  }
  const loadBackups = () => fill("backups-list", t("No backups yet."), async () => {
    const { backups, maxSnapshots = 5 } = await apiJson("/api/backups", { token: session.access_token });
    el("backup-count").textContent = t("{count} of {most}", { count: backups.length, most: maxSnapshots });
    return backups.map((backup) => (ui) => ui.listRow(
      backup.label,
      facts(shown(backup.created_at), `Streamerz ${backup.desktop_version}`, `${Math.max(1, Math.round(backup.size_bytes / 1024))} KB`),
      textButton(ui, "download", t("Download"), backup.label, () => saveBackup(backup)),
      textButton(ui, "trash-2", t("Delete"), backup.label, () => confirmRemoval({
        title: t('Delete "{name}"?', { name: backup.label }), text: t("This can't be undone."),
        verb: t("Delete"), path: "/api/backups/" + backup.id, done: t("Backup deleted."), refresh: loadBackups,
      }), true),
    ));
  });

  // Overlays saved here before, what creators gave or offered, and what this account published.
  const loadLibrary = () => fill("library-list", t("Overlays and packs that creators share with you show up here."), async () => {
    const [{ designs }, { published = [], unlocked = [] }] = await Promise.all([
      apiJson("/api/designs", { token: session.access_token }),
      apiJson("/api/entitlements", { token: session.access_token }),
    ]);
    const save = (ui, item) => textButton(ui, "download", t("Download"), item.title, () => download(item));
    const remove = (ui, item, verb, title, path, done) => textButton(ui, "trash-2", verb, item.title,
      () => confirmRemoval({ title, text: t("This can't be undone."), verb, path, done, refresh: loadLibrary }), true);
    return [
      ...unlocked.map((item) => (ui) => (item.template_kind === "pack"
        ? ui.listRow(item.title, t("Install it in Streamerz: Accounts > My packs."))
        : ui.listRow(item.title, t("From a creator"), save(ui, item)))),
      ...designs.map((item) => (ui) => (item.owned
        ? ui.listRow(item.title, t("Saved {date}", { date: shown(item.updated_at) }), save(ui, item),
          remove(ui, item, t("Delete"), t('Delete "{name}"?', { name: item.title }), "/api/designs/" + item.id, t('Deleted "{name}".', { name: item.title })))
        : ui.listRow(item.title, t("Shared with you"), save(ui, item)))),
      ...published.map((item) => (ui) => ui.listRow(item.title, t("Published by you"),
        remove(ui, item, t("Unpublish"), t('Unpublish "{name}"?', { name: item.title }), "/api/marketplace/" + item.id, t('Unpublished "{name}".', { name: item.title })))),
    ];
  });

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
    el("identity").textContent = next?.user.email ?? "";
    updateAvatar(next?.user);
    window.dispatchEvent(new CustomEvent("streamerz:account", { detail: next?.user ?? null }));
    if (next) {
      notice("");
      el("code").value = "";
      el("code-form").hidden = true;
      if (pairing) showPairing(next);
      else for (const load of [loadProfile, loadDevices, loadBackups, loadLibrary]) load();
    } else {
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
