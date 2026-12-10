const { slugify, toMarkdown } = require("./markdown");

async function importConversation(vault, normalizePath, settings, result) {
  const folder = normalizePath(settings.importFolder || "Imported ChatGPT").replace(/^\/+|\/+$/g, "");
  if (folder && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
  const prefix = folder ? `${folder}/` : "";
  const base = slugify(result.data.title);
  let path = normalizePath(`${prefix}${base}.md`);
  let suffix = 2;
  while (vault.getAbstractFileByPath(path)) path = normalizePath(`${prefix}${base} (${suffix++}).md`);
  await vault.create(path, toMarkdown(result.data, result.sourceUrl, result.messages));
  return path;
}

module.exports = { importConversation };
