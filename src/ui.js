const { Modal, PluginSettingTab, Setting } = require("obsidian");

class UrlModal extends Modal {
  constructor(app, onSubmit) { super(app); this.onSubmit = onSubmit; }
  onOpen() {
    const { contentEl } = this; contentEl.empty(); contentEl.createEl("h2", { text: "Import ChatGPT share link" });
    const input = contentEl.createEl("input", { type: "url", placeholder: "https://chatgpt.com/share/..." });
    input.style.width = "100%"; input.focus();
    const button = contentEl.createEl("button", { text: "Import" }); button.style.marginTop = "12px";
    const submit = () => { const value = input.value.trim(); if (value) { this.close(); this.onSubmit(value); } };
    button.addEventListener("click", submit); input.addEventListener("keydown", (event) => { if (event.key === "Enter") submit(); });
  }
  onClose() { this.contentEl.empty(); }
}

class ShareImporterSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this; containerEl.empty();
    new Setting(containerEl).setName("Import folder").setDesc("Vault-relative folder for imported notes.")
      .addText((text) => text.setPlaceholder("Imported ChatGPT").setValue(this.plugin.settings.importFolder)
        .onChange(async (value) => { this.plugin.settings.importFolder = value.trim() || "Imported ChatGPT"; await this.plugin.saveSettings(); }));
  }
}

module.exports = { ShareImporterSettings, UrlModal };
