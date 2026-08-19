import { App, PluginSettingTab, Setting } from "obsidian";
import type BulletBasePlugin from "./main";
import { SourceAction } from "./types";

export class BulletBaseSettingTab extends PluginSettingTab {
	plugin: BulletBasePlugin;

	constructor(app: App, plugin: BulletBasePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const settings = this.plugin.settings;

		new Setting(containerEl)
			.setName("Selected lines")
			.setDesc("What happens to the lines the entry was made from.")
			.addDropdown((drop) =>
				drop
					.addOption("link", "Replace with a link to the entry")
					.addOption("leave", "Leave them as they are")
					.addOption("remove", "Remove them")
					.setValue(settings.sourceAction)
					.onChange(async (value) => {
						settings.sourceAction = value as SourceAction;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Open the new entry")
			.setDesc("Open the created note in a new tab instead of staying where you are.")
			.addToggle((toggle) =>
				toggle.setValue(settings.openAfterCreate).onChange(async (value) => {
					settings.openAfterCreate = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Fallback folder")
			.setDesc('Used when a base has no file.inFolder("…") filter. Empty means next to the .base file.')
			.addText((text) =>
				text
					.setPlaceholder("Inbox")
					.setValue(settings.fallbackFolder)
					.onChange(async (value) => {
						settings.fallbackFolder = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Last base")
			.setDesc(settings.lastBasePath || "None yet — it is remembered after the first entry.")
			.addButton((btn) =>
				btn
					.setButtonText("Forget")
					.setDisabled(!settings.lastBasePath)
					.onClick(async () => {
						settings.lastBasePath = "";
						settings.lastViews = {};
						await this.plugin.saveSettings();
						this.display();
					}),
			);
	}
}
