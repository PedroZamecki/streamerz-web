const element = (id) => document.getElementById(id);
const notice = (text) => {
  element("notice").textContent = text;
};

async function start() {
  const configResponse = await fetch("/api/pilot");
  if (!configResponse.ok) throw new Error();
  const config = await configResponse.json();
  if (config.contact) {
    element("mail").href = "mailto:" + config.contact;
    element("contact").hidden = false;
  }
  if (!config.enabled) {
    notice("Account access is currently closed.");
    return;
  }
  const { AuthClient } = await import("@supabase/auth-js");
  const auth = new AuthClient({
    url: config.url + "/auth/v1",
    headers: { apikey: config.key, Authorization: "Bearer " + config.key },
    storageKey: "streamerz-pilot-" + new URL(config.url).host,
    flowType: "pkce",
  });
  let session;
  let generation = 0;
  let interested;
  let codeEmail;
  const interest = element("interest");

  async function preference(method) {
    const current = ++generation;
    interest.disabled = true;
    try {
      const response = await fetch("/api/backup-interest", {
        method,
        headers: { Authorization: "Bearer " + session.access_token },
      });
      if (!response.ok) throw new Error();
      const value = await response.json();
      if (typeof value.interested !== "boolean") throw new Error();
      if (generation !== current) return;
      interested = value.interested;
      interest.textContent = interested
        ? "Withdraw request"
        : "Request cloud backups";
      notice(
        interested
          ? "Your backup request is recorded."
          : "You can request a backup here.",
      );
    } catch {
      if (generation !== current) return;
      interested = undefined;
      interest.textContent = "Reload preference";
      notice("Could not confirm your saved preference. Reload it to check.");
    } finally {
      if (generation === current) interest.disabled = false;
    }
  }
  interest.onclick = () =>
    preference(
      interested === undefined ? "GET" : interested ? "DELETE" : "PUT",
    );
  auth.onAuthStateChange((_event, next) => {
    const sameAccount = session && session.user.id === next?.user.id;
    session = next;
    element("signin").hidden = Boolean(next);
    element("account").hidden = !next;
    if (sameAccount) return;
    generation++;
    element("identity").textContent = next?.user.email ?? "";
    if (next) {
      element("code").value = "";
      element("code-form").hidden = true;
      interested = undefined;
      preference("GET");
    } else {
      notice("Sign in with your invited address.");
    }
  });

  async function submit(button, operation, failure) {
    button.disabled = true;
    try {
      if ((await operation()).error) throw new Error();
      return true;
    } catch {
      notice(failure);
      return false;
    } finally {
      button.disabled = false;
    }
  }
  element("email-form").onsubmit = async (event) => {
    event.preventDefault();
    const email = element("email").value.trim();
    if (
      await submit(
        event.submitter,
        () =>
          auth.signInWithOtp({
            email,
            options: { shouldCreateUser: false },
          }),
        "Could not send a code. Check your invitation and try again.",
      )
    ) {
      codeEmail = email;
      element("code-form").hidden = false;
      element("code").focus();
      notice("Enter the code sent to your invited email address.");
    }
  };
  element("code-form").onsubmit = (event) => {
    event.preventDefault();
    submit(
      event.submitter,
      () =>
        auth.verifyOtp({
          email: codeEmail,
          token: element("code").value.trim(),
          type: "email",
        }),
      "The code could not be verified. Request another code.",
    );
  };
  element("google").onclick = (event) =>
    submit(
      event.currentTarget,
      () =>
        auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: location.origin + "/pilot/" },
        }),
      "Google sign-in is unavailable. Try your email instead.",
    );
  element("signout").onclick = (event) =>
    submit(
      event.currentTarget,
      () => auth.signOut({ scope: "local" }),
      "Could not sign out. Please try again.",
    );
}
start().catch(() =>
  notice("Account service unavailable. Please try again later."),
);
