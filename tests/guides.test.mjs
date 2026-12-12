import test from "node:test";
import assert from "node:assert/strict";
import { guideRoute, isNewerRelease, translationPath } from "../src/lib/guides.js";
import { renderDoc } from "../src/lib/markdown.js";

test("guide routes cover the listed docs, translations and every reference page", () => {
  assert.equal(guideRoute("docs/AUTOMATION.md"), "/guides/automation/");
  assert.equal(guideRoute("docs/AUTOMATION.pt-BR.md"), "/guides/automation/");
  assert.equal(guideRoute("docs/OVERLAYS.md"), "/guides/overlay-api/");
  assert.equal(guideRoute("docs/reference/triggers/twitch-chat.md"), "/guides/reference/triggers/twitch-chat/");
  assert.equal(guideRoute("docs/PLAN.md"), null);
  assert.equal(translationPath("docs/CHAT.md", "pt-BR"), "docs/CHAT.pt-BR.md");
  assert.equal(translationPath("docs/CHAT.md", "en"), "docs/CHAT.md");
  assert.equal(isNewerRelease("v1.14.0", "v1.13.0"), true);
  assert.equal(isNewerRelease("v1.13.0", "v1.13.0"), false);
  assert.equal(isNewerRelease("v1.12.3", "v1.13.0"), false);
  assert.equal(isNewerRelease("v1.13.0", ""), true);
});

test("repository Markdown renders safely with links kept on the site", () => {
  const { html, title, description } = renderDoc([
    "# Chat (triggers)",
    "",
    "Reads `chat` from [TikTok](TIKTOK.md#gifts) and [a trigger](reference/triggers/kick-chat.md).",
    "",
    "## Chat",
    "## Chat",
    "",
    "<img src=x onerror=alert(1)>",
    "",
    "[bad](javascript:alert(1)) [mail](mailto:a@b.c) [plan](../PLAN.md) ![shot](../assets/a.png)",
    "",
    "| A | B |",
    "| - | - |",
    "| 1 | 2 |",
  ].join("\n"), { path: "docs/CHAT.md", tag: "v1.2.3" });

  assert.equal(title, "Chat (triggers)");
  assert.equal(description, "Reads chat from TikTok and a trigger.");
  assert.match(html, /<h1 id="chat-triggers">/);
  assert.match(html, /<h2 id="chat">Chat<\/h2>\n<h2 id="chat-1">/);
  assert.match(html, /href="\/guides\/tiktok\/#gifts"/);
  assert.match(html, /href="\/guides\/reference\/triggers\/kick-chat\/"/);
  assert.match(html, /href="https:\/\/github\.com\/PedroZamecki\/streamerz\/blob\/v1\.2\.3\/PLAN\.md" rel="noopener"/);
  assert.match(html, /src="https:\/\/raw\.githubusercontent\.com\/PedroZamecki\/streamerz\/v1\.2\.3\/assets\/a\.png"/);
  assert.match(html, /href="mailto:a@b.c"/);
  assert.doesNotMatch(html, /javascript:|<img src=x/);
  assert.match(html, /&#60;img src=x onerror=alert\(1\)&#62;/);
  assert.match(html, /<div class="table-scroll"><table>/);
});
