function isEmpty(value) {
  return value == null || value === false || value === 0 || value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (value && typeof value === "object" && Object.keys(value).length === 0);
}

function safeJson(value) {
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function decodeHtmlEntities(value) {
  return String(value ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function readBalanced(source, start, open = "[", close = "]") {
  let depth = 0;
  let quote = "";
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote) { if (character === quote && source[index - 1] !== "\\") quote = ""; continue; }
    if (character === '"' || character === "'" || character === "`") { quote = character; continue; }
    if (character === open) depth += 1;
    if (character === close && --depth === 0) return source.slice(start, index + 1);
  }
  return "";
}

function parseLiteralArray(source) {
  try {
    const normalized = String(source)
      .replace(/([{,]\s*)([a-zA-Z_$][\w$]*)\s*:/g, '$1"$2":')
      .replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(normalized);
  } catch { return null; }
}

function extractUiData(value) {
  const source = String(value);
  const variables = {};
  let output = "";
  let cursor = 0;
  const declaration = /\{@body\s+const\s+/g;
  let match;
  while ((match = declaration.exec(source))) {
    output += source.slice(cursor, match.index);
    const rest = source.slice(declaration.lastIndex);
    const state = rest.match(/^\[([a-zA-Z_$][\w$]*),[^\]]+\]\s*=\s*DIL\.useState\(([^)]*)\)\}/);
    if (state) {
      const initial = state[2].trim();
      variables[state[1]] = initial === "[]" ? [] : initial === "{}" ? {} : /^-?\d+(?:\.\d+)?$/.test(initial) ? Number(initial) : "";
      cursor = declaration.lastIndex + state[0].length;
      declaration.lastIndex = cursor;
      continue;
    }
    const name = rest.match(/^([a-zA-Z_$][\w$]*)\s*=\s*/);
    if (!name) { cursor = declaration.lastIndex; continue; }
    const arrayStart = declaration.lastIndex + name[0].length;
    if (source[arrayStart] !== "[") { cursor = declaration.lastIndex; continue; }
    const literal = readBalanced(source, arrayStart);
    const parsed = parseLiteralArray(literal);
    if (parsed) variables[name[1]] = parsed;
    const end = arrayStart + literal.length;
    const close = source.indexOf("}", end);
    cursor = close >= 0 ? close + 1 : end;
    declaration.lastIndex = cursor;
  }
  return { text: output + source.slice(cursor), variables };
}

function removeUiEventAttributes(value) {
  const source = String(value);
  const pattern = /\b(?:onClick|onChange|checked|lineThrough)\s*=\s*\{/g;
  let output = "";
  let cursor = 0;
  let match;
  while ((match = pattern.exec(source))) {
    output += source.slice(cursor, match.index);
    let depth = 0;
    let quote = "";
    let end = match.index + match[0].length - 1;
    for (let index = end; index < source.length; index += 1) {
      const character = source[index];
      if (quote) { if (character === quote && source[index - 1] !== "\\") quote = ""; continue; }
      if (character === '"' || character === "'" || character === "`") { quote = character; continue; }
      if (character === "{") depth += 1;
      if (character === "}" && --depth === 0) { end = index; break; }
    }
    cursor = end + 1;
    pattern.lastIndex = cursor;
  }
  return output + source.slice(cursor);
}

function parseEachItems(source) {
  return [...String(source).matchAll(/\{([^{}]*)\}/g)].map((match) => {
    const item = {};
    for (const field of match[1].matchAll(/([a-zA-Z_$][\w$]*)\s*:\s*(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?))/g)) {
      item[field[1]] = field[2] ?? field[3] ?? Number(field[4]);
    }
    return item;
  });
}

function evaluateBinding(expression, variables) {
  const value = String(expression).trim();
  const ternary = value.match(/^(.+?)\?\s*("[^"]*"|'[^']*'|[^:]+)\s*:\s*("[^"]*"|'[^']*'|.+)$/);
  if (ternary) return evaluateBinding(evaluateCondition(ternary[1], variables) ? ternary[2] : ternary[3], variables);
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) return value.slice(1, -1);
  const indexed = value.match(/^([a-zA-Z_$][\w$]*)\[(\d+)\]$/);
  if (indexed) return variables[indexed[1]]?.[Number(indexed[2])] ?? "";
  const direct = value.match(/^([a-zA-Z_$][\w$]*)\.([a-zA-Z_$][\w$]*)$/);
  if (direct) return variables[direct[1]]?.[direct[2]] ?? "";
  if (/^[a-zA-Z_$][\w$]*$/.test(value)) return variables[value] ?? "";
  const arithmetic = value.replace(/([a-zA-Z_$][\w$]*)\.([a-zA-Z_$][\w$]*)/g, (_, object, key) => {
    const number = variables[object]?.[key];
    return typeof number === "number" ? String(number) : "nan";
  }).replace(/\b(i)\b/g, () => String(variables.i ?? 0));
  return safeNumber(arithmetic);
}

function safeNumber(expression) {
  const tokens = String(expression).match(/\d+(?:\.\d+)?|[()+*/-]/g);
  if (!tokens || tokens.join("") !== String(expression).replace(/\s+/g, "")) return "";
  const values = [], operators = [];
  const precedence = { "+": 1, "-": 1, "*": 2, "/": 2 };
  const apply = () => { const b = values.pop(); const a = values.pop(); const op = operators.pop(); if (a === undefined || b === undefined) throw new Error(); values.push(op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b); };
  try {
    for (const token of tokens) {
      if (/^\d/.test(token)) values.push(Number(token));
      else if (token === "(") operators.push(token);
      else if (token === ")") { while (operators.at(-1) !== "(") apply(); operators.pop(); }
      else { while (operators.length && operators.at(-1) !== "(" && precedence[operators.at(-1)] >= precedence[token]) apply(); operators.push(token); }
    }
    while (operators.length) apply();
    return values.length === 1 && Number.isFinite(values[0]) ? values[0] : "";
  } catch { return ""; }
}

function resolveOperand(value, variables) {
  const trimmed = String(value).trim();
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (/^[a-zA-Z_$][\w$]*$/.test(trimmed)) return variables[trimmed];
  const property = trimmed.match(/^([a-zA-Z_$][\w$]*)\.([a-zA-Z_$][\w$]*)$/);
  if (property) return variables[property[1]]?.[property[2]];
  const calculated = evaluateBinding(trimmed, variables);
  return calculated === "" ? undefined : calculated;
}

function evaluateCondition(expression, variables) {
  const match = String(expression).trim().match(/^(.+?)\s*(===|==|!==|!=|<=|>=|<|>)\s*(.+)$/);
  if (!match) return false;
  const left = resolveOperand(match[1], variables);
  const right = resolveOperand(match[3], variables);
  if (left === undefined || right === undefined) return false;
  switch (match[2]) {
    case "===": case "==": return left === right;
    case "!==": case "!=": return left !== right;
    case "<=": return left <= right;
    case ">=": return left >= right;
    case "<": return left < right;
    case ">": return left > right;
    default: return false;
  }
}

function collectionItems(expression, variables = {}) {
  const value = String(expression).trim();
  if (Array.isArray(variables[value])) return variables[value];
  if (value.startsWith("[") && value.endsWith("]")) return parseEachItems(value);
  const generated = value.match(/^Array\.from\(\{\s*length\s*:\s*([^}]+)\}\)$/);
  if (generated) {
    const length = Number(evaluateBinding(generated[1], variables));
    if (Number.isInteger(length) && length >= 0) return Array.from({ length: Math.min(200, length) }, () => ({}));
  }
  return null;
}

function expandIfBlocks(value, variables) {
  return String(value).replace(/\{#if\s+([^}]+)\}([\s\S]*?)\{\/if\}/g, (_, condition, body) => {
    const show = evaluateCondition(condition, variables) || /\.includes\(/.test(condition);
    return show ? body : "";
  });
}

function expandTemplateBindings(value, variables) {
  return String(value).replace(/\{`([\s\S]*?)`\}/g, (_, template) => template.replace(/\$\{([^}]+)\}/g, (match, expression) => {
    const result = evaluateBinding(expression, variables);
    return result === "" ? match : String(result);
  }));
}

function expandAttributeBindings(value, variables) {
  return String(value).replace(/(=\s*)\{`([\s\S]*?)`\}/g, (_, prefix, template) => `${prefix}"${template.replace(/\$\{([^}]+)\}/g, (match, expression) => evaluateBinding(expression, variables))}"`)
    .replace(/(=\s*)\{([^{}]+)\}/g, (_, prefix, expression) => `${prefix}"${evaluateBinding(expression, variables)}"`);
}

function expandTextBindings(value, variables) {
  return String(value).replace(/\{([^{}]+)\}/g, (match, expression) => {
    if (/^\/?#|^@/.test(expression.trim())) return match;
    const result = evaluateBinding(expression, variables);
    return result === "" ? match : String(result);
  });
}

function stripUnsupportedTemplates(value) {
  return String(value)
    .replace(/\{#each\s+[\s\S]*?\s+as\s+\w+(?:\s*,\s*\w+)?\}/g, "")
    .replace(/\{\/each\}/g, "")
    .replace(/\{#if\s+[^}]+\}/g, "")
    .replace(/\{\/if\}/g, "")
    .replace(/\{(?:[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*|\[[^\]]+\])?(?:\([^}]*\))?|[a-zA-Z_$][\w$]*\.[a-zA-Z_$][\w$]*[^}]*)\}/g, "");
}

function expandSvgEachBlocks(value, context = {}) {
  return String(value).replace(/\{#each\s+([\s\S]*?)\s+as\s+(\w+)(?:\s*,\s*(\w+))?\}([\s\S]*?)\{\/each\}/g, (_, expression, itemName, indexName, body) => {
    const items = collectionItems(expression, context);
    if (!items) return _;
    return items.map((item, index) => {
      const variables = { ...context, [itemName]: item, ...(indexName ? { [indexName]: index } : {}), i: index };
      return expandAttributeBindings(expandIfBlocks(body, variables), variables).replace(/\{([^{}]+)\}/g, (match, binding) => {
        const result = evaluateBinding(binding, variables);
        return result === "" ? match : String(result);
      });
    }).join("");
  });
}

function uiAttribute(attributes, name) {
  const match = String(attributes).match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{([^}]*)\\}|([^\\s>]+))`));
  return match ? (match[1] ?? match[2] ?? match[3] ?? match[4]).replace(/\/$/, "") : "";
}

function uiStyle(attributes, tag) {
  const styles = [];
  const gap = uiAttribute(attributes, "gap");
  const padding = uiAttribute(attributes, "padding");
  const flex = uiAttribute(attributes, "flex");
  const height = uiAttribute(attributes, "height");
  const width = uiAttribute(attributes, "width");
  const background = uiAttribute(attributes, "background");
  const radius = uiAttribute(attributes, "radius");
  const direction = uiAttribute(attributes, "direction");
  const align = uiAttribute(attributes, "align");
  const justify = uiAttribute(attributes, "justify");
  const columns = uiAttribute(attributes, "columns");
  if (tag === "grid") styles.push("display:grid", `grid-template-columns:repeat(${/^\d+$/.test(columns) ? columns : 1},minmax(0,1fr))`);
  else styles.push("display:flex", `flex-direction:${direction === "row" || tag === "row" ? "row" : "column"}`);
  if (/^\d+$/.test(gap)) styles.push(`gap:${Math.min(20, Number(gap) * 4)}px`);
  if (/^\d+$/.test(padding)) styles.push(`padding:${Math.min(80, Number(padding) * 4)}px`);
  if (/^\d+(?:\.\d+)?$/.test(flex)) styles.push(`flex:${flex}`);
  if (/^\d+(?:\.\d+)?(?:px|%)?$/.test(height)) styles.push(`height:${/^\d+$/.test(height) ? Number(height) * 4 : height}${/^\d+$/.test(height) ? "px" : ""}`);
  if (/^\d+(?:\.\d+)?(?:px|%)?$/.test(width)) styles.push(`width:${/^\d+$/.test(width) ? Number(width) * 4 : width}${/^\d+$/.test(width) ? "px" : ""}`);
  if (/^#[0-9a-f]{3,8}$/i.test(background)) styles.push(`background:${background}`);
  else if (background === "surface-tertiary") styles.push("background:var(--background-modifier-border)");
  else if (background === "surface") styles.push("background:var(--background-secondary)");
  if (radius) styles.push(`border-radius:${radius === "full" ? "9999px" : radius === "lg" ? "12px" : radius === "md" ? "8px" : "4px"}`);
  if (align) styles.push(`align-items:${align}`);
  if (justify) styles.push(`justify-content:${justify}`);
  return styles.join(";");
}

function convertChatgptUi(value) {
  return String(value)
    .replace(/<spacer\s*\/>/gi, '<span style="flex:1"></span>')
    .replace(/<divider\b[^>]*\/>/gi, "<hr>")
    .replace(/<button\b[^>]*>/gi, "")
    .replace(/<\/button>/gi, "")
    .replace(/<icon\b([^>]*)\/>/gi, (_, attributes) => /name\s*=\s*["']arrow-down["']/i.test(attributes) ? "↓" : "")
    .replace(/<(row|grid|grid-item|pressable|card)\b[^>]*\/>/gi, "")
    .replace(/<box\b([^>]*)\/>/gi, (_, attributes) => `<span style="${uiStyle(attributes, "box")}"></span>`)
    .replace(/<checkbox\b[^>]*>/gi, "☐ ")
    .replace(/<\/(?:row|box|grid|grid-item|pressable|card|checkbox)>/gi, "")
    .replace(/<(?:row|grid|grid-item|pressable|card|box)\b[^>]*>/gi, "")
    .replace(/<\/?(?:caption|title|text)\b[^>]*>/gi, "")
    .replace(/<list\b[^>]*>/gi, "")
    .replace(/<list-item\b[^>]*>/gi, "- ")
    .replace(/<\/list(?:-item)?>/gi, "");
}

function convertBoldMarkup(value) {
  return String(value).replace(/\*\*((?:(?!\*\*)[\s\S])+?)\*\*/g, "<strong>$1</strong>");
}

function removeNonCodeIndent(value) {
  return String(value).replace(/^[ \t]+/gm, "");
}

function normalizeSvgMarkup(value) {
  return expandSvgEachBlocks(value).replace(/<svg\b([^>]*)>[\s\S]*?<\/svg>/gi, (svg) => {
    const opening = svg.match(/^<svg\b([^>]*)>/i);
    if (!opening) return svg;
    const attributes = opening[1];
    const viewBox = attributes.match(/viewBox\s*=\s*["']0\s+0\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)["']/i);
    let next = attributes
      .replace(/\btextAnchor\s*=/g, "text-anchor=")
      .replace(/\bfontSize\s*=/g, "font-size=")
      .replace(/\bfillOpacity\s*=/g, "fill-opacity=")
      .replace(/\bstrokeWidth\s*=/g, "stroke-width=")
      .replace(/\bstrokeLinecap\s*=/g, "stroke-linecap=")
      .replace(/\bstrokeLinejoin\s*=/g, "stroke-linejoin=");
    if (viewBox) next = next.replace(/\bwidth\s*=\s*["']100%["']/i, "");
    if (viewBox && !/\bheight\s*=/.test(next)) next += ` height="${viewBox[2]}"`;
    if (viewBox && !/\bwidth\s*=/.test(next)) next += ` width="${viewBox[1]}"`;
    if (!/\bstyle\s*=/.test(next)) next += ' style="max-width:100%;height:auto;display:block"';
    const body = svg.slice(opening[0].length, -6)
      .replace(/\btextAnchor\s*=/g, "text-anchor=")
      .replace(/\bfontSize\s*=/g, "font-size=")
      .replace(/\bfillOpacity\s*=/g, "fill-opacity=")
      .replace(/\bstrokeWidth\s*=/g, "stroke-width=")
      .replace(/\bstrokeLinecap\s*=/g, "stroke-linecap=")
      .replace(/\bstrokeLinejoin\s*=/g, "stroke-linejoin=");
    return `<svg${next}>${body}</svg>`;
  });
}

function normalizeChatText(value) {
  const cleaned = removeUiEventAttributes(decodeHtmlEntities(value)
    .replace(/\\([\\`*_{}\[\]()#+.!<>|~-])/g, "$1")
    .replace(/\\\//g, "/")
    .replace(/\u00a0/g, " "));
  const materialized = extractUiData(cleaned);
  const codeBlocks = [];
  const protectedText = materialized.text.replace(/```[\s\S]*?```/g, (code) => {
    const token = `__chatgpt_code_${codeBlocks.length}__`;
    codeBlocks.push(code);
    return token;
  });
  const expanded = expandTextBindings(expandAttributeBindings(expandSvgEachBlocks(protectedText, materialized.variables), materialized.variables), materialized.variables);
  const svgs = [];
  const masked = stripUnsupportedTemplates(expanded).replace(/<svg\b[\s\S]*?<\/svg>/gi, (svg) => {
    const token = `__chatgpt_svg_${svgs.length}__`;
    svgs.push(removeNonCodeIndent(normalizeSvgMarkup(svg)));
    return token;
  });
  return convertBoldMarkup(removeNonCodeIndent(convertChatgptUi(masked)))
    .replace(/__chatgpt_svg_(\d+)__/g, (_, index) => svgs[Number(index)])
    .replace(/__chatgpt_code_(\d+)__/g, (_, index) => codeBlocks[Number(index)]);
}

function tableToMarkdown(value) {
  const table = typeof value === "string" ? value.trim() : value;
  if (typeof table === "string") {
    if (/^\s*\|?.+\|\s*$/m.test(table) && /\|\s*:?-{3,}/.test(table)) return normalizeChatText(table);
    return "";
  }
  if (!table || typeof table !== "object") return "";
  const rows = Array.isArray(table.rows) ? table.rows : Array.isArray(table.data) ? table.data : Array.isArray(table) ? table : [];
  let headers = table.headers || table.columns;
  if (!Array.isArray(headers) && rows.length && rows.every((row) => row && typeof row === "object" && !Array.isArray(row))) {
    headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  }
  if (!Array.isArray(headers) || !headers.length || !rows.length) return "";
  const cells = (row) => Array.isArray(row) ? row : headers.map((header) => row?.[header] ?? "");
  const clean = (cell) => normalizeChatText(typeof cell === "string" ? cell : safeJson(cell)).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
  return [
    `| ${headers.map(clean).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${cells(row).map(clean).join(" | ")} |`),
  ].join("\n");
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
  const assetId = String(pointer).replace(/^sediment:\/\//, "");
  if (/^file_[a-z0-9_-]+$/i.test(assetId)) {
    const url = `https://chatgpt.com/backend-api/files/download/${assetId}`;
    return `![${label}](${url})\n\n<!-- source: ${pointer} -->`;
  }
  return `> [!abstract] ${label}\n> Asset pointer: \`${pointer}\``;
}

function partToText(part) {
  if (typeof part === "string") return normalizeChatText(part);
  if (!part || typeof part !== "object") return "";
  const type = String(part.content_type || part.type || "").toLowerCase();
  if (/image|video|animation|audio|asset_pointer/.test(type)) return assetToText(part);
  if (/json|graph|chart|table/.test(type)) {
    const value = part.json ?? part.data ?? part.value ?? part.text ?? part;
    if (/table/.test(type)) return tableToMarkdown(value) || fenced(typeof value === "string" ? normalizeChatText(value) : safeJson(value), "json");
    return fenced(typeof value === "string" ? value : safeJson(value), "json");
  }
  if (typeof part.text === "string") return normalizeChatText(part.text);
  if (typeof part.content === "string") return normalizeChatText(part.content);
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
  if (/^code$|code_block/.test(type)) return fenced(normalizeChatText(content.text ?? content.code ?? ""), metadata.language || content.language || "");
  if (/execution_output|output/.test(type)) return fenced(normalizeChatText(content.text ?? content.output ?? content.result ?? ""), "text");
  if (/json|graph|chart|table/.test(type)) {
    const value = content.json ?? content.data ?? content.value ?? content.text ?? content;
    if (/table/.test(type)) return tableToMarkdown(value) || fenced(typeof value === "string" ? normalizeChatText(value) : safeJson(value), "json");
    return fenced(typeof value === "string" ? value : safeJson(value), "json");
  }
  if (typeof content.text === "string") return normalizeChatText(content.text);
  if (typeof content.output === "string") return fenced(normalizeChatText(content.output), "text");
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
    const text = normalizeChatText(contentToText(content, metadata)).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!text) continue;
    const previous = messages[messages.length - 1];
    if (previous && previous.role === role) previous.content += `\n\n${text}`;
    else messages.push({ role, content: text });
  }
  if (!messages.length) throw new Error("No visible user/assistant messages were found.");
  return messages;
}

function collectAssets(data) {
  const assets = new Map();
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    const pointer = value.asset_pointer || value.asset_id;
    if (pointer && /^sediment:\/\/file_/i.test(String(pointer))) {
      const id = String(pointer).replace(/^sediment:\/\//i, "");
      assets.set(id, { id, pointer: String(pointer), type: String(value.content_type || value.type || "asset"), label: value.alt || value.title || id });
    }
    Object.values(value).forEach(visit);
  };
  visit(data);
  return [...assets.values()];
}

module.exports = { extractMessages, linearizeMapping, partsToText, contentToText, partToText, decodeHtmlEntities, normalizeChatText, tableToMarkdown, collectAssets };
