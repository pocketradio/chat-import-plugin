const { slugify, toMarkdown } = require("./markdown");

function extensionFor(asset) {
  const type = String(asset.type || "").toLowerCase();
  if (type.includes("video")) return ".mp4";
  if (type.includes("animation")) return ".gif";
  if (type.includes("audio")) return ".mp3";
  return ".png";
}

async function importAssets(vault, normalizePath, folder, result, request) {
  if (!request || !Array.isArray(result.assets) || !result.assets.length) return new Map();
  const assetFolder = normalizePath(`${folder}/assets`);
  if (!vault.getAbstractFileByPath(assetFolder)) await vault.createFolder(assetFolder);
  const local = new Map();
  for (const asset of result.assets) {
    try {
      const query = result.conversationId ? `?conversation_id=${encodeURIComponent(result.conversationId)}&inline=true` : "";
      const response = await request({ url: `https://chatgpt.com/backend-api/files/download/${asset.id}${query}`, headers: { "User-Agent": "Mozilla/5.0" }, throw: false });
      if (response.status !== 200 || !response.arrayBuffer) continue;
      const name = asset.id.replace(/[^a-z0-9_-]/gi, "_") + extensionFor(asset);
      const path = normalizePath(`${assetFolder}/${name}`);
      if (!vault.getAbstractFileByPath(path)) await vault.createBinary(path, response.arrayBuffer);
      local.set(asset.id, path);
    } catch { /* keep the original remote fallback in the note */ }
  }
  return local;
}

function replaceLocalAssets(messages, localAssets) {
  if (!localAssets.size) return messages;
  return messages.map((message) => {
    let content = message.content;
    for (const [id, path] of localAssets) content = content.replaceAll(`https://chatgpt.com/backend-api/files/download/${id}`, path.split("/").map(encodeURIComponent).join("/"));
    return { ...message, content };
  });
}

async function importConversation(vault, normalizePath, settings, result, request) {
  const folder = normalizePath(settings.importFolder || "Imported ChatGPT").replace(/^\/+|\/+$/g, "");
  if (folder && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
  const localAssets = await importAssets(vault, normalizePath, folder || ".", result, request);
  const prefix = folder ? `${folder}/` : "";
  const base = slugify(result.data.title);
  let path = normalizePath(`${prefix}${base}.md`);
  let suffix = 2;
  while (vault.getAbstractFileByPath(path)) path = normalizePath(`${prefix}${base} (${suffix++}).md`);
  await vault.create(path, toMarkdown(result.data, result.sourceUrl, replaceLocalAssets(result.messages, localAssets)));
  return path;
}

module.exports = { importConversation };
