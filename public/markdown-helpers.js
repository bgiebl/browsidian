"use strict";

(function (root) {
  function escapeHtml(s) {
    return (s ?? "")
      .toString()
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function safeHref(href) {
    const raw = (href || "").trim();
    if (!raw) return "";
    const lower = raw.toLowerCase();
    if (lower.startsWith("javascript:")) return "";
    if (lower.startsWith("data:")) return "";
    if (lower.startsWith("vbscript:")) return "";
    return raw;
  }

  function stripMdExtension(pathStr) {
    const s = (pathStr || "").toString();
    return s.toLowerCase().endsWith(".md") ? s.slice(0, -3) : s;
  }

  const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg"]);

  function isImagePath(p) {
    const m = (p || "").toString().toLowerCase().match(/\.([a-z0-9]+)$/);
    return !!(m && IMAGE_EXTS.has(m[1]));
  }

  function isExternalUrl(href) {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test((href || "").toString());
  }

  const SUPPORTED_IMAGE_MIME = new Map([
    ["image/png", "png"],
    ["image/jpeg", "jpg"],
    ["image/jpg", "jpg"],
    ["image/gif", "gif"],
    ["image/webp", "webp"],
    ["image/svg+xml", "svg"]
  ]);

  function imageExtFromMime(mime) {
    if (!mime) return null;
    return SUPPORTED_IMAGE_MIME.get(mime.toLowerCase()) || null;
  }

  function uniqueNameFromTaken(baseName, takenLowerSet) {
    if (!takenLowerSet.has(baseName.toLowerCase())) return baseName;
    const dot = baseName.lastIndexOf(".");
    const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
    const ext = dot > 0 ? baseName.slice(dot) : "";
    for (let i = 1; i < 10000; i++) {
      const candidate = `${stem}-${i}${ext}`;
      if (!takenLowerSet.has(candidate.toLowerCase())) return candidate;
    }
    throw new Error("Could not generate unique filename");
  }

  function renderWikilinkEmbed(bang, inner, resolveAssetUrl) {
    const [left, ...rest] = (inner || "").split("|");
    const targetRaw = (left || "").trim();
    const labelRaw = (rest.length ? rest.join("|") : left || "").trim();
    if (bang && isImagePath(targetRaw)) {
      const url = resolveAssetUrl(targetRaw);
      if (!url) return { kind: "literal", html: escapeHtml(`![[${inner}]]`) };
      const pipeRaw = rest.length ? rest.join("|").trim() : "";
      const sizeMatch = pipeRaw.match(/^(\d+)(?:x(\d+))?$/i);
      const altEsc = escapeHtml(sizeMatch ? targetRaw : (pipeRaw || targetRaw));
      let styleAttr = "";
      if (sizeMatch) {
        const w = sizeMatch[1];
        const h = sizeMatch[2];
        styleAttr = ` style="width:${w}px;max-width:${w}px${h ? `;height:${h}px` : ""}"`;
      }
      return {
        kind: "img",
        html: `<img src="${escapeHtml(url)}" alt="${altEsc}" loading="lazy"${styleAttr} />`
      };
    }
    const fileTarget = targetRaw.split("#")[0].trim();
    if (!fileTarget) return { kind: "literal", html: escapeHtml(labelRaw || targetRaw || "") };
    const data = encodeURIComponent(fileTarget);
    const labelHtml = escapeHtml(labelRaw || targetRaw);
    return { kind: "link", html: `<a href="#" data-wikilink="${escapeHtml(data)}">${labelHtml}</a>` };
  }

  const api = {
    escapeHtml,
    safeHref,
    stripMdExtension,
    isImagePath,
    isExternalUrl,
    imageExtFromMime,
    uniqueNameFromTaken,
    renderWikilinkEmbed,
    IMAGE_EXTS,
    SUPPORTED_IMAGE_MIME
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    Object.assign(root, api);
  }
})(typeof window !== "undefined" ? window : globalThis);
