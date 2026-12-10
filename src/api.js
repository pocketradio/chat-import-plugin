const { parseShareUrl } = require("./url");
const { extractMessages, collectAssets } = require("./parser");

async function fetchConversation(request, input) {
  const { id, canonical } = parseShareUrl(input);
  const response = await request({ url: `https://chatgpt.com/backend-api/share/${id}`, headers: { "User-Agent": "Mozilla/5.0" }, throw: false });
  if (response.status !== 200) throw new Error(`ChatGPT returned HTTP ${response.status}. The link may be private, deleted, or expired.`);
  let data;
  try { data = response.json; } catch { data = JSON.parse(response.text); }
  if (!data || typeof data !== "object") throw new Error("ChatGPT returned an invalid conversation payload.");
  return {
    data,
    sourceUrl: canonical,
    conversationId: data.conversation_id || data.conversationId || data.id || "",
    assets: collectAssets(data),
    messages: extractMessages(data),
  };
}

module.exports = { fetchConversation };
