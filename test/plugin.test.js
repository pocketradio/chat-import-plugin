const test = require("node:test");
const assert = require("node:assert/strict");
const { parseShareUrl } = require("../src/url");
const { extractMessages, linearizeMapping, contentToText, normalizeChatText, tableToMarkdown } = require("../src/parser");
const { slugify, toMarkdown } = require("../src/markdown");
const { fetchConversation } = require("../src/api");
const { importConversation } = require("../src/vault");

const sampleUrl = "https://chatgpt.com/share/68121cb1-e234-8005-a86b-5f924a0f7784";

test("accepts supported share URL forms", () => {
  assert.deepEqual(parseShareUrl("https://www.chatgpt.com/share/ABCDEF12?x=1"), { id: "abcdef12", canonical: "https://chatgpt.com/share/abcdef12" });
  assert.equal(parseShareUrl("chat.openai.com/share/abcdef12/").id, "abcdef12");
});
test("rejects unsafe or unsupported URLs", () => {
  for (const value of ["", "https://example.com/share/abcdef12", "https://chatgpt.com/c/abcdef12", "https://chatgpt.com/share/not-an-id"]) assert.throws(() => parseShareUrl(value));
});

test("extracts visible messages and filters hidden/non-final nodes", () => {
  const messages = extractMessages({ linear_conversation: [
    { message: { author: { role: "system" }, content: { content_type: "text", parts: ["hidden"] } } },
    { message: { author: { role: "user" }, content: { content_type: "text", parts: ["Hello"] } } },
    { message: { author: { role: "assistant" }, channel: "analysis", content: { content_type: "text", parts: ["skip"] } } },
    { message: { author: { role: "assistant" }, channel: "final", content: { content_type: "multimodal_text", parts: ["Hi", { content_type: "image_asset_pointer" }] } } },
  ] });
  assert.deepEqual(messages, [{ role: "user", content: "Hello" }, { role: "assistant", content: "Hi\n\n> [!abstract] image asset pointer\n> Asset pointer: `unknown`" }]);
});

test("preserves JSON and graph payloads as fenced JSON", () => {
  const messages = extractMessages({ linear_conversation: [
    { message: { author: { role: "assistant" }, content: { content_type: "json", data: { nodes: [{ id: "a" }], edges: [] } } } },
    { message: { author: { role: "assistant" }, content: { content_type: "graph", json: "{\"x\":[1,2]}" } } },
  ] });
  assert.match(messages[0].content, /```json/);
  assert.match(messages[0].content, /nodes/);
  assert.match(messages[0].content, /\{"x":\[1,2\]\}/);
});

test("preserves generated image, animation, and video assets", () => {
  const messages = extractMessages({ linear_conversation: [{ message: { author: { role: "assistant" }, content: {
    content_type: "multimodal_text", parts: [
      { content_type: "image_asset_pointer", asset_pointer: "sediment://image-1", alt: "Generated image" },
      { content_type: "animation_asset_pointer", asset_pointer: "sediment://animation-1", title: "Generated animation" },
      { content_type: "video_asset_pointer", url: "https://cdn.example.test/video.mp4", title: "Generated video" },
    ],
  } } }] });
  assert.match(messages[0].content, /sediment:\/\/image-1/);
  assert.match(messages[0].content, /sediment:\/\/animation-1/);
  assert.match(messages[0].content, /https:\/\/cdn\.example\.test\/video\.mp4/);
});

test("preserves code and execution output individually", () => {
  assert.match(contentToText({ content_type: "code", text: "console.log(1)" }, { language: "javascript" }), /```javascript/);
  assert.match(contentToText({ content_type: "execution_output", output: "1\n2" }), /```text/);
});

test("decodes escaped markdown and html entities", () => {
  const text = normalizeChatText("&#x20; \\*bold\\* \\<box\\> \\`code\\`");
  assert.equal(text, "*bold*  `code`");
});

test("renders structured tables as markdown tables", () => {
  const markdown = tableToMarkdown({ headers: ["name", "value"], rows: [["a", "1"], ["b", "2"]] });
  assert.equal(markdown, "| name | value |\n| --- | --- |\n| a | 1 |\n| b | 2 |");
  const messages = extractMessages({ linear_conversation: [{ message: { author: { role: "assistant" }, content: { content_type: "table", data: { headers: ["a", "b"], rows: [["1", "2"]] } } } }] });
  assert.match(messages[0].content, /\| a \| b \|/);
});

test("expands chatgpt svg template loops and preserves intrinsic dimensions", () => {
  const source = `<svg viewBox="0 0 320 180" width="100%">{#each [{x:4,y:8,w:125,t:"UserService"},{x:191,y:8,w:125,t:"Database Interface"}] as n}<rect x={n.x} y={n.y} width={n.w}/><text x={n.x+n.w/2}>{n.t}</text>{/each}</svg>`;
  const output = normalizeChatText(source);
  assert.equal((output.match(/<rect/g) || []).length, 2);
  assert.match(output, /<text x="66\.5">UserService<\/text>/);
  assert.match(output, /height="180"/);
  assert.match(output, /width="320"/);
  assert.match(output, /text-anchor|style="max-width:100%/);
  assert.doesNotMatch(output, /#each|n\.x|n\.t/);
});

test("converts phase progress ui into readable obsidian html", () => {
  const source = String.raw`\\<row align="center">\\
  \\&#x20; \\<caption>Target: 45 minutes\\</caption>\\
  \\&#x20; \\<spacer/>\\
  \\&#x20; \\<caption>Phase 2 of 8\\</caption>\\
\\</row>\\
\\<box direction="row" gap={1}>\\
  \\&#x20; {#each Array.from({length:8}) as _,i}\\
  \\&#x20;   \\<box height={6} flex={1} radius="full" background={i<=1?"#16a34a":"surface-tertiary"}/>\\
  \\&#x20; {/each}\\
\\</box>`;
  const output = normalizeChatText(source);
  assert.doesNotMatch(output, /#each|<row|<box|<caption|<spacer/);
  assert.equal((output.match(/background:#16a34a/g) || []).length, 2);
  assert.equal((output.match(/background:var\(--background-modifier-border\)/g) || []).length, 6);
  assert.match(output, /Target: 45 minutes/);
  assert.match(output, /Phase 2 of 8/);
});

test("renders nested prototype svg conditions and template paths", () => {
  const source = '<svg viewBox="0 0 320 240" width="100%">{#each [{y:5,t:"dog",d:"Own property: bark()"},{y:67,t:"animal",d:"Own property: eat()"},{y:129,t:"Object.prototype",d:"toString()"},{y:191,t:"null",d:"End"}] as n,i}<rect y={n.y} fill={i===1?"#0d9488":"#64748b"}/><text y={n.y+17}>{n.t}</text>{#if i<3}<path d={`M160 ${n.y+45} v15`}/>{/if}{/each}</svg>';
  const output = normalizeChatText(source);
  assert.equal((output.match(/<rect/g) || []).length, 4);
  assert.equal((output.match(/<path/g) || []).length, 3);
  assert.match(output, /d="M160 50 v15"/);
  assert.doesNotMatch(output, /#each|#if|\$\{|n\.y/);
});

test("materializes chatgpt body data and resolves checklist expressions", () => {
  const source = '{@body const topics=["one","two"]}{@body const [done,setDone]=DIL.useState([])}<text>{done.length}/{topics.length}</text><box width={`${done.length/topics.length*100}%`}>{#each topics as topic,i}<checkbox>{topic}</checkbox>{/each}</box> **bold label**';
  const output = normalizeChatText(source);
  assert.match(output, /0\/2/);
  assert.match(output, /one/);
  assert.match(output, /two/);
  assert.match(output, /<strong>bold label<\/strong>/);
  assert.doesNotMatch(output, /done\.length|topics\.length|\{@body|\{#each|\*\*bold/);
});

test("keeps markdown tables and fenced code parseable inside chatgpt containers", () => {
  const source = '<box><caption>Methods</caption>\n\n| Method | Behaviour |\n|---|---|\n| `Promise.all()` | Fulfills when all fulfill |\n\n**Backend use cases:**\n\n```javascript\nconst value = await Promise.all(tasks);\n```\n</box>';
  const output = normalizeChatText(source);
  assert.match(output, /\| Method \| Behaviour \|/);
  assert.match(output, /\| `Promise\.all\(\)` \| Fulfills when all fulfill \|/);
  assert.match(output, /<strong>Backend use cases:<\/strong>/);
  assert.match(output, /```javascript[\s\S]*Promise\.all\(tasks\)/);
  assert.doesNotMatch(output, /<div/);
});

test("removes ui indentation so html and svg are rendered instead of code", () => {
  const output = normalizeChatText('    <box>\n      **Label**\n      <svg viewBox="0 0 10 10">\n        <rect width="10" height="10"/>\n      </svg>\n    </box>\n    <box height={6} width="0%"/>');
  assert.doesNotMatch(output, /^[ \t]+</m);
  assert.match(output, /<strong>Label<\/strong>/);
  assert.match(output, /<svg viewBox="0 0 10 10"/);
  assert.match(output, /<span style="[^"]*width:0%/);
});

test("preserves unknown structured parts instead of silently dropping them", () => {
  const messages = extractMessages({ linear_conversation: [{ message: { author: { role: "assistant" }, content: {
    content_type: "multimodal_text", parts: [{ content_type: "custom_chart", data: { points: [1, 2] } }],
  } } }] });
  assert.match(messages[0].content, /points/);
});

test("linearizes mapping data from the current node", () => {
  const mapping = { root: { children: ["u"] }, u: { parent: "root", children: ["a"], message: { author: { role: "user" } } }, a: { parent: "u", children: [], message: { author: { role: "assistant" } } } };
  assert.equal(linearizeMapping(mapping, "a").length, 3);
});

test("renders frontmatter and safe filenames", () => {
  assert.match(slugify("A:/bad? title*"), /A/);
  const markdown = toMarkdown({ title: "Demo", create_time: 0 }, sampleUrl, [{ role: "user", content: "Hello" }], new Date("2026-01-01T00:00:00Z"));
  assert.match(markdown, /title: "Demo"/); assert.match(markdown, /## User 1/);
});

test("fetches and parses a successful endpoint response", async () => {
  const result = await fetchConversation(async (options) => ({ status: 200, json: { title: "Demo", linear_conversation: [
    { message: { author: { role: "user" }, content: { content_type: "text", parts: ["Question"] } } },
    { message: { author: { role: "assistant" }, content: { content_type: "text", parts: ["Answer"] } } },
  ] }, options }), sampleUrl);
  assert.equal(result.messages.length, 2); assert.equal(result.data.title, "Demo");
});

test("fails closed on non-200 responses", async () => {
  await assert.rejects(() => fetchConversation(async () => ({ status: 404, text: "" }), sampleUrl), /HTTP 404/);
});

test("writes duplicate-safe notes to a vault adapter", async () => {
  const files = new Map();
  const vault = { getAbstractFileByPath: (path) => files.has(path) ? { path } : null, createFolder: async (path) => files.set(path, { path, folder: true }), create: async (path, content) => files.set(path, { path, content }) };
  const result = { data: { title: "Demo" }, sourceUrl: sampleUrl, messages: [{ role: "user", content: "Hi" }] };
  const first = await importConversation(vault, (x) => x, { importFolder: "Imported ChatGPT" }, result);
  const second = await importConversation(vault, (x) => x, { importFolder: "Imported ChatGPT" }, result);
  assert.equal(first, "Imported ChatGPT/Demo.md"); assert.equal(second, "Imported ChatGPT/Demo (2).md"); assert.match(files.get(first).content, /## User 1/);
});

