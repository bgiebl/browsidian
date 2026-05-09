"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const helpers = require("../public/markdown-helpers.js");

const {
  escapeHtml,
  safeHref,
  stripMdExtension,
  isImagePath,
  isExternalUrl,
  imageExtFromMime,
  uniqueNameFromTaken,
  renderWikilinkEmbed
} = helpers;

test("escapeHtml escapes the five HTML-significant characters", () => {
  assert.equal(escapeHtml("<a href=\"x\">it's & ok</a>"),
    "&lt;a href=&quot;x&quot;&gt;it&#39;s &amp; ok&lt;/a&gt;");
});

test("escapeHtml handles null/undefined/non-strings", () => {
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
  assert.equal(escapeHtml(42), "42");
});

test("safeHref blocks dangerous schemes", () => {
  assert.equal(safeHref("javascript:alert(1)"), "");
  assert.equal(safeHref("JavaScript:alert(1)"), ""); // case-insensitive
  assert.equal(safeHref("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(safeHref("vbscript:alert(1)"), "");
});

test("safeHref preserves http/https/relative/anchor links", () => {
  assert.equal(safeHref("https://example.com"), "https://example.com");
  assert.equal(safeHref("http://x"), "http://x");
  assert.equal(safeHref("relative/path.png"), "relative/path.png");
  assert.equal(safeHref("#anchor"), "#anchor");
});

test("safeHref returns empty for nullish/blank input", () => {
  assert.equal(safeHref(null), "");
  assert.equal(safeHref(""), "");
  assert.equal(safeHref("   "), "");
});

test("stripMdExtension removes a trailing .md (case-insensitive)", () => {
  assert.equal(stripMdExtension("note.md"), "note");
  assert.equal(stripMdExtension("Note.MD"), "Note");
  assert.equal(stripMdExtension("nested/folder/note.md"), "nested/folder/note");
});

test("stripMdExtension leaves non-.md paths alone", () => {
  assert.equal(stripMdExtension("image.png"), "image.png");
  assert.equal(stripMdExtension("note.markdown"), "note.markdown");
  assert.equal(stripMdExtension(""), "");
});

test("isImagePath recognises supported extensions", () => {
  for (const name of ["a.png", "b.JPG", "c.jpeg", "d.gif", "e.webp", "f.svg"]) {
    assert.equal(isImagePath(name), true, name);
  }
});

test("isImagePath rejects non-image and unsupported extensions", () => {
  for (const name of ["note.md", "doc.pdf", "foo.bmp", "bare", ""]) {
    assert.equal(isImagePath(name), false, name);
  }
});

test("isExternalUrl matches http/https/protocol-prefixed URLs", () => {
  assert.equal(isExternalUrl("https://example.com/x.png"), true);
  assert.equal(isExternalUrl("http://x"), true);
  assert.equal(isExternalUrl("file:///a"), true);
  assert.equal(isExternalUrl("mailto://x"), true);
});

test("isExternalUrl rejects relative paths and anchors", () => {
  assert.equal(isExternalUrl("image.png"), false);
  assert.equal(isExternalUrl("/api/file"), false);
  assert.equal(isExternalUrl("../up.png"), false);
  assert.equal(isExternalUrl("#anchor"), false);
});

test("imageExtFromMime maps MIME types to canonical extensions", () => {
  assert.equal(imageExtFromMime("image/png"), "png");
  assert.equal(imageExtFromMime("image/jpeg"), "jpg");
  assert.equal(imageExtFromMime("IMAGE/JPEG"), "jpg"); // case-insensitive
  assert.equal(imageExtFromMime("image/gif"), "gif");
  assert.equal(imageExtFromMime("image/webp"), "webp");
  assert.equal(imageExtFromMime("image/svg+xml"), "svg");
});

test("imageExtFromMime returns null for unsupported MIMEs", () => {
  assert.equal(imageExtFromMime("application/pdf"), null);
  assert.equal(imageExtFromMime(""), null);
  assert.equal(imageExtFromMime(null), null);
  assert.equal(imageExtFromMime(undefined), null);
});

test("uniqueNameFromTaken returns the original when no collision", () => {
  const taken = new Set(["existing.png"]);
  assert.equal(uniqueNameFromTaken("new.png", taken), "new.png");
});

test("uniqueNameFromTaken adds -1, -2 on collision (case-insensitive)", () => {
  const taken = new Set(["cat.png"]);
  assert.equal(uniqueNameFromTaken("cat.png", taken), "cat-1.png");
  taken.add("cat-1.png");
  assert.equal(uniqueNameFromTaken("cat.png", taken), "cat-2.png");
});

test("uniqueNameFromTaken treats casing as a collision", () => {
  const taken = new Set(["screenshot.png"]);
  // Caller passes lowercased set; mixed-case base normalises down.
  assert.equal(uniqueNameFromTaken("Screenshot.png", taken), "Screenshot-1.png");
});

test("uniqueNameFromTaken handles names with no extension", () => {
  const taken = new Set(["readme"]);
  assert.equal(uniqueNameFromTaken("readme", taken), "readme-1");
});

test("uniqueNameFromTaken handles names starting with a dot", () => {
  const taken = new Set([".hidden"]);
  // Leading dot doesn't count as an extension separator (lastIndexOf > 0).
  assert.equal(uniqueNameFromTaken(".hidden", taken), ".hidden-1");
});

// renderWikilinkEmbed: the wikilink/image-embed dispatch we added.
const fakeResolver = (rel) => `/api/file?path=${encodeURIComponent(rel)}`;

test("renderWikilinkEmbed: plain wikilink → link", () => {
  const r = renderWikilinkEmbed("", "Note", fakeResolver);
  assert.equal(r.kind, "link");
  assert.match(r.html, /^<a href="#" data-wikilink="Note">Note<\/a>$/);
});

test("renderWikilinkEmbed: aliased wikilink uses the alias as label", () => {
  const r = renderWikilinkEmbed("", "Note|Alias", fakeResolver);
  assert.equal(r.kind, "link");
  assert.match(r.html, /data-wikilink="Note">Alias<\/a>/);
});

test("renderWikilinkEmbed: image embed (bare filename)", () => {
  const r = renderWikilinkEmbed("!", "cat.png", fakeResolver);
  assert.equal(r.kind, "img");
  assert.match(r.html, /src="\/api\/file\?path=cat.png"/);
  assert.match(r.html, /alt="cat.png"/);
  assert.match(r.html, /loading="lazy"/);
  assert.ok(!/style=/.test(r.html), "no style attr without size pipe");
});

test("renderWikilinkEmbed: image embed with width-only pipe", () => {
  const r = renderWikilinkEmbed("!", "cat.png|400", fakeResolver);
  assert.equal(r.kind, "img");
  assert.match(r.html, /style="width:400px;max-width:400px"/);
  assert.match(r.html, /alt="cat.png"/, "numeric pipe is width, alt falls back to filename");
});

test("renderWikilinkEmbed: image embed with WxH pipe", () => {
  const r = renderWikilinkEmbed("!", "cat.png|400x300", fakeResolver);
  assert.match(r.html, /style="width:400px;max-width:400px;height:300px"/);
});

test("renderWikilinkEmbed: image embed with non-numeric pipe → alt text", () => {
  const r = renderWikilinkEmbed("!", "cat.png|My caption", fakeResolver);
  assert.equal(r.kind, "img");
  assert.match(r.html, /alt="My caption"/);
  assert.ok(!/style=/.test(r.html));
});

test("renderWikilinkEmbed: !-prefixed non-image falls back to wikilink", () => {
  const r = renderWikilinkEmbed("!", "note.md", fakeResolver);
  assert.equal(r.kind, "link", "graceful degradation: ![[note.md]] becomes a link, not a broken img");
});

test("renderWikilinkEmbed: empty resolver result preserves the literal", () => {
  const r = renderWikilinkEmbed("!", "missing.png", () => "");
  assert.equal(r.kind, "literal");
  assert.equal(r.html, "![[missing.png]]");
});

test("renderWikilinkEmbed: section anchor stripped from link target", () => {
  const r = renderWikilinkEmbed("", "Note#Heading", fakeResolver);
  assert.equal(r.kind, "link");
  assert.match(r.html, /data-wikilink="Note"/, "anchor is dropped from data-wikilink");
});

test("renderWikilinkEmbed: HTML-significant chars in target are escaped", () => {
  const r = renderWikilinkEmbed("", "Note<script>", fakeResolver);
  assert.equal(r.kind, "link");
  assert.ok(!r.html.includes("<script>"), "raw <script> never reaches the HTML");
  assert.match(r.html, /&lt;script&gt;/);
});

test("renderWikilinkEmbed: empty inner returns escaped empty literal", () => {
  // The replacer regex requires at least one char inside [[…]], but defensively
  // calling with "" should still produce a safe result rather than throwing.
  const r = renderWikilinkEmbed("", "|just-alias", fakeResolver);
  assert.equal(r.kind, "literal");
  assert.equal(r.html, "just-alias");
});
