function isEmpty(value) {
  return value == null || value === false || value === 0 || value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (value && typeof value === "object" && Object.keys(value).length === 0);
}

function safeJson(value) {
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function fenced(text, language = "") {
  const value = String(text ?? "");
  let fence = "```";
  while (value.includes(fence)) fence += "`";
  return `${fence}${language}\n${value}\n${fence}`;
}

function assetToText(part) {
  const kind = String(part.content_type || part.type || "asset").replace(/_/g, " ");
  const pointer = part.asset_pointer || part.asset_id || part.id || "unknown";
  const url = part.url || part.download_url || part.image_url || part.video_url;
  const label = part.alt || part.title || kind;
  if (url && /^https?:\/\//i.test(url)) {
    if (/image|photo|picture/i.test(kind)) return `![${label}](${url})`;
    return `[${label}](${url})`;
  }
  return `> [!abstract] ${label}\n> Asset pointer: \`${pointer}\``;
}

function partToText(part) {
  if (typeof part === "string") return part;
  if (!part || typeof part !== "object") return "";
  const type = String(part.content_type || part.type || "").toLowerCase();
  if (/image|video|animation|audio|asset_pointer/.test(type)) return assetToText(part);
  if (/json|graph|chart|table/.test(type)) {
    const value = part.json ?? part.data ?? part.value ?? part.text ?? part;
    return fenced(typeof value === "string" ? value : safeJson(value), "json");
  }
  if (typeof part.text === "string") return part.text;
  if (typeof part.content === "string") return part.content;
  if (part.content && typeof part.content === "object") return safeJson(part.content);
  return safeJson(part);
}

function partsToText(parts) {
  if (typeof parts === "string") return parts;
  if (!Array.isArray(parts)) return "";
  return parts.map(partToText).filter(Boolean).join("\n\n");
}

function contentToText(content, metadata = {}) {
  const type = String(content.content_type || "").toLowerCase();
  if (content.parts !== undefined) return partsToText(content.parts);
  if (/^code$|code_block/.test(type)) return fenced(content.text ?? content.code ?? "", metadata.language || content.language || "");
  if (/execution_output|output/.test(type)) return fenced(content.text ?? content.output ?? content.result ?? "", "text");
  if (/json|graph|chart|table/.test(type)) {
    const value = content.json ?? content.data ?? content.value ?? content.text ?? content;
    return fenced(typeof value === "string" ? value : safeJson(value), "json");
  }
  if (typeof content.text === "string") return content.text;
  if (typeof content.output === "string") return fenced(content.output, "text");
  if (content.data !== undefined) return fenced(safeJson(content.data), "json");
  return "";
}

function linearizeMapping(mapping, currentNode) {
  let id = typeof currentNode === "string" && mapping[currentNode] ? currentNode : null;
  if (!id) for (const [key, node] of Object.entries(mapping)) if (node && Array.isArray(node.children) && node.children.length === 0) id = key;
  const chain = [];
  const seen = new Set();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id); chain.push(mapping[id]); id = mapping[id].parent;
  }
  return chain.reverse();
}

function extractMessages(data) {
  const nodes = Array.isArray(data.linear_conversation) && data.linear_conversation.length
    ? data.linear_conversation : (data.mapping ? linearizeMapping(data.mapping, data.current_node) : []);
  const messages = [];
  for (const node of nodes) {
    const message = node && node.message;
    if (!message) continue;
    const role = message.author && message.author.role;
    if (role !== "user" && role !== "assistant") continue;
    const metadata = message.metadata || {};
    if (!isEmpty(metadata.is_visually_hidden_from_conversation)) continue;
    if (role === "assistant" && message.channel && message.channel !== "final") continue;
    if (message.recipient && message.recipient !== "all") continue;
    const content = message.content || {};
    const text = contentToText(content, metadata).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!text) continue;
    const previous = messages[messages.length - 1];
    if (previous && previous.role === role) previous.content += `\n\n${text}`;
    else messages.push({ role, content: text });
  }
  if (!messages.length) throw new Error("No visible user/assistant messages were found.");
  return messages;
}

module.exports = { extractMessages, linearizeMapping, partsToText, contentToText, partToText };
