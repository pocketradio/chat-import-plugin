function yamlString(value) { return JSON.stringify(String(value)).replace(/\\u2028|\\u2029/g, ""); }

function slugify(value) {
  const slug = String(value || "ChatGPT conversation").normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  return (slug || "ChatGPT conversation").slice(0, 100);
}

function toMarkdown(data, sourceUrl, messages, now = new Date()) {
  const title = String(data.title || "ChatGPT conversation").trim() || "ChatGPT conversation";
  const created = data.create_time ? new Date(Number(data.create_time) * 1000).toISOString() : "";
  const updated = data.update_time ? new Date(Number(data.update_time) * 1000).toISOString() : "";
  const lines = ["---", `title: ${yamlString(title)}`, `source: ${yamlString(sourceUrl)}`, "provider: chatgpt", `imported_at: ${yamlString(now.toISOString())}`, created ? `created: ${yamlString(created)}` : "", updated ? `updated: ${yamlString(updated)}` : "", "---", "", `# ${title}`, ""].filter(Boolean);
  messages.forEach((message, index) => lines.push(`## ${message.role === "user" ? "User" : "Assistant"} ${index + 1}`, "", message.content, ""));
  return lines.join("\n");
}

module.exports = { slugify, toMarkdown };
