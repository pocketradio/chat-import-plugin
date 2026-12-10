const test = require("node:test");
const assert = require("node:assert/strict");
const { parseShareUrl } = require("../src/url");
const { extractMessages, linearizeMapping, contentToText } = require("../src/parser");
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
