const { Plugin, Notice, requestUrl, normalizePath } = require("obsidian");
const { DEFAULT_SETTINGS } = require("./src/constants");
const { fetchConversation } = require("./src/api");
const { importConversation } = require("./src/vault");
const { ShareImporterSettings, UrlModal } = require("./src/ui");

module.exports = class ChatGPTShareImporter extends Plugin {
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new ShareImporterSettings(this.app, this));
    const openImporter = () => new UrlModal(this.app, (url) => this.importUrl(url)).open();
    this.addCommand({ id: "import-chatgpt-share", name: "Import ChatGPT share link", callback: openImporter });
    this.addRibbonIcon("download", "Import ChatGPT share link", openImporter);
  }

  async loadSettings() { this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()); }
  async saveSettings() { await this.saveData(this.settings); }

  async importUrl(url) {
    const notice = new Notice("Importing ChatGPT conversation…", 0);
    try {
      const result = await fetchConversation(requestUrl, url);
      const path = await importConversation(this.app.vault, normalizePath, this.settings, result, requestUrl);
      notice.hide(); new Notice(`Imported ${result.messages.length} messages into ${path}`);
    } catch (error) {
      notice.hide(); new Notice(`Import failed: ${error && error.message ? error.message : String(error)}`, 10000);
    }
  }
};
