const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const notices = [];
class PluginStub {
  addSettingTab(tab) { this.settingTab = tab; }
  addCommand(command) { this.command = command; }
  addRibbonIcon(_icon, _name, callback) { this.ribbonCallback = callback; }
  async loadData() { return {}; }
  async saveData(data) { this.savedData = data; }
}
class ModalStub {}
class PluginSettingTabStub {}
class SettingStub {
  setName() { return this; }
  setDesc() { return this; }
  addText() { return this; }
}
class NoticeStub {
  constructor(message) { notices.push(message); }
  hide() {}
}

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "obsidian") {
    return {
      Plugin: PluginStub,
      Modal: ModalStub,
      PluginSettingTab: PluginSettingTabStub,
      Setting: SettingStub,
      Notice: NoticeStub,
      normalizePath: (path) => path.replaceAll("\\", "/"),
      requestUrl: async () => ({
        status: 200,
        json: {
          title: "Adapter test",
          linear_conversation: [
            { message: { author: { role: "user" }, content: { content_type: "text", parts: ["Question"] } } },
            { message: { author: { role: "assistant" }, content: { content_type: "text", parts: ["Answer"] } } },
          ],
        },
      }),
    };
  }
  return originalLoad(request, parent, isMain);
};
const Plugin = require("../main");
Module._load = originalLoad;

test("loads through the Obsidian API surface and writes a note", async () => {
  const files = new Map();
  const plugin = new Plugin();
  plugin.app = {
    vault: {
      getAbstractFileByPath: (path) => files.has(path) ? { path } : null,
      createFolder: async (path) => files.set(path, { path, folder: true }),
      create: async (path, content) => files.set(path, { path, content }),
    },
  };
  await plugin.onload();
  assert.equal(plugin.command.id, "import-chatgpt-share");
  await plugin.importUrl("https://chatgpt.com/share/68121cb1-e234-8005-a86b-5f924a0f7784");
  assert.ok(files.has("Imported ChatGPT/Adapter test.md"));
  assert.match(files.get("Imported ChatGPT/Adapter test.md").content, /## Assistant 2/);
  assert.match(notices.join("\n"), /Imported 2 messages/);
});
