import { Editor, Notice, Plugin } from "obsidian";
import { deriveEntry, readBaseSpec } from "./baseparse";
import { readBase, resolveBaseLink } from "./basefiles";
import { LineSelection, createEntry, selectedLines, targetFolder } from "./create";
import { BaseEntryModal, EntryChoice } from "./modal";
import { SelectionParts, parseSelection } from "./selection";
import { BulletBaseSettingTab } from "./settings";
import { BulletBaseSettings, DEFAULT_SETTINGS } from "./types";

export default class BulletBasePlugin extends Plugin {
	settings: BulletBaseSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addCommand({
			id: "convert-selection-to-entry",
			name: "Convert selection to base entry",
			editorCallback: (editor) => this.prompt(editor),
		});

		this.addCommand({
			id: "convert-selection-to-last-base",
			name: "Convert selection to last used base",
			editorCallback: (editor) => void this.quick(editor),
		});

		this.addSettingTab(new BulletBaseSettingTab(this.app, this));
	}

	/** Ask which base, then create. */
	private prompt(editor: Editor): void {
		const taken = this.take(editor);
		if (!taken) return;

		new BaseEntryModal(this.app, this.settings, taken.parts, (choice) => {
			void this.commit(editor, taken.selection, taken.parts, choice);
		}).open();
	}

	/** Same thing, straight into the base used last. */
	private async quick(editor: Editor): Promise<void> {
		const path = this.settings.lastBasePath;
		if (!path) {
			new Notice("No base used yet — run “Convert selection to base entry” first.");
			return;
		}

		const base = resolveBaseLink(this.app, path).file;
		if (!base) {
			new Notice(`Base not found: ${path}`);
			return;
		}

		const taken = this.take(editor);
		if (!taken) return;

		const content = await readBase(this.app, base);
		if (content.error) {
			new Notice(content.error);
			return;
		}

		const views = readBaseSpec(content.parsed).views;
		const saved = this.settings.lastViews[base.path];
		const viewName = views.some((v) => v.name === saved) ? saved : (views[0]?.name ?? null);
		const spec = deriveEntry(content.parsed, viewName);

		await this.commit(editor, taken.selection, taken.parts, {
			base,
			viewName,
			folder: targetFolder(spec, base, this.settings),
			spec,
		});
	}

	private take(editor: Editor): { selection: LineSelection; parts: SelectionParts } | null {
		const selection = selectedLines(editor);
		const parts = parseSelection(selection.text);
		if (parts.error) {
			new Notice(parts.error);
			return null;
		}
		return { selection, parts };
	}

	private async commit(
		editor: Editor,
		selection: LineSelection,
		parts: SelectionParts,
		choice: EntryChoice,
	): Promise<void> {
		try {
			const file = await createEntry(
				this.app,
				editor,
				{ folder: choice.folder, props: choice.spec.props, tags: choice.spec.tags, parts, selection },
				this.settings,
			);

			this.settings.lastBasePath = choice.base.path;
			if (choice.viewName) this.settings.lastViews[choice.base.path] = choice.viewName;
			await this.saveSettings();

			new Notice(`“${file.basename}” added to ${choice.base.basename}`);
			if (this.settings.openAfterCreate) await this.app.workspace.getLeaf(true).openFile(file);
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			new Notice(`Could not create the entry: ${message}`);
		}
	}

	async loadSettings(): Promise<void> {
		const stored = await this.loadData();
		this.settings = Object.assign({}, DEFAULT_SETTINGS, stored ?? {});
		if (typeof this.settings.lastViews !== "object" || this.settings.lastViews === null) {
			this.settings.lastViews = {};
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
