// Real Mailpit email reader for local Supabase CLI (`http://127.0.0.1:54324`).
// Fetches actual GoTrue OTP emails so integration and Playwright tests use real Auth tokens.

export async function clearMailpit(mailpitUrl) {
  await fetch(`${mailpitUrl}/api/v1/messages`, { method: "DELETE" }).catch(() => {});
}

export async function waitForOtpCode(mailpitUrl, email, { timeoutMs = 15_000 } = {}) {
  const target = email.toLowerCase();
  const deadline = Date.now() + timeoutMs;
  let lastSeen = "none";

  while (Date.now() < deadline) {
    const res = await fetch(`${mailpitUrl}/api/v1/messages`);
    if (res.ok) {
      const data = await res.json();
      const messages = Array.isArray(data.messages) ? data.messages : [];
      const hit = messages.find((m) =>
        (m.To || []).some((addr) => (addr.Address || "").toLowerCase() === target),
      );
      if (hit?.ID) {
        const msgRes = await fetch(`${mailpitUrl}/api/v1/message/${hit.ID}`);
        if (msgRes.ok) {
          const full = await msgRes.json();
          const body = `${full.Text || ""}\n${full.HTML || ""}`;
          lastSeen = `subject="${full.Subject || ""}" text=${JSON.stringify((full.Text || "").slice(0, 140))}`;
          // Match 6-digit OTP code from GoTrue's email template.
          const match = body.match(/\b([0-9]{6})\b/);
          if (match) return match[1];
        }
      } else {
        lastSeen = `${messages.length} message(s) in inbox`;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Mailpit OTP email for ${email} (last seen: ${lastSeen})`);
}
