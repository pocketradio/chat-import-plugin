const DEFAULT_SETTINGS = Object.freeze({ importFolder: "Imported ChatGPT" });
const SUPPORTED_HOSTS = new Set(["chatgpt.com", "www.chatgpt.com", "chat.openai.com"]);

module.exports = { DEFAULT_SETTINGS, SUPPORTED_HOSTS };
