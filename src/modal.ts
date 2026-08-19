// The prompt: pick a base (paste a link or type a name), pick a view, see exactly what
// will be written, then create.

import { AbstractInputSuggest, App, DropdownComponent, Modal, Setting, TFile } from "obsidian";
import { deriveEntry, readBaseSpec } from "./baseparse";
import { listBaseFiles, readBase, resolveBaseLink } from "./basefiles";
import { targetFolder } from "./create";
import { formatFrontmatter } from "./entry";
import { SelectionParts } from "./selection";
import { BaseSpec, BulletBaseSettings, EntrySpec } from "./types";

export interface EntryChoice {
	base: TFile;
	viewName: string | null;
	folder: string;
	spec: EntrySpec;
}

export class BaseEntryModal extends Modal {
	private settings: BulletBaseSettings;
	private parts: SelectionParts;
	private onChoose: (choice: EntryChoice) => void;

	private inputEl!: HTMLInputElement;
	private suggest!: BaseFileSuggest;
	private viewSetting!: Setting;
	private viewDropdown!: DropdownComponent;
	private previewEl!: HTMLElement;
	private createButton!: HTMLButtonElement;

	private base: TFile | null = null;
	private parsed: unknown = null;
	private spec: BaseSpec | null = null;
	private viewName: string | null = null;
	private loadError: string | null = null;
	/** Guards against a slow read of an earlier base overwriting the current one. */
	private loadToken = 0;

	constructor(
		app: App,
		settings: BulletBaseSettings,
		parts: SelectionParts,
		onChoose: (choice: EntryChoice) => void,
	) {
		super(app);
		this.settings = settings;
		this.parts = parts;
		this.onChoose = onChoose;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.addClass("bb-modal");

		new Setting(contentEl).setName(`New entry: ${this.parts.title}`).setHeading();

		new Setting(contentEl)
			.setName("Base")
			.setDesc("Paste a base link, or type to search.")
			.addText((text) => {
				text.setPlaceholder("[[Todo.base]]");
				this.inputEl = text.inputEl;
				this.inputEl.addClass("bb-base-input");
				this.suggest = new BaseFileSuggest(this.app, this.inputEl, (file) => {
					this.inputEl.value = `[[${file.basename}.base]]`;
					void this.load(true);
				});
				text.onChange(() => void this.load(false));
			});

		this.viewSetting = new Setting(contentEl).setName("View").addDropdown((drop) => {
			this.viewDropdown = drop;
			drop.onChange((name) => {
				this.viewName = name || null;
				this.refresh();
			});
		});

		this.previewEl = contentEl.createDiv({ cls: "bb-preview" });

		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((btn) => {
				btn.setButtonText("Create entry").setCta().onClick(() => this.submit());
				this.createButton = btn.buttonEl;
			});

		// Enter belongs to the suggestion list while that is open, so it is guarded.
		this.scope.register([], "Enter", () => {
			if (this.suggest.isOpen) return true;
			this.submit();
			return false;
		});

		if (this.settings.lastBasePath) {
			this.inputEl.value = `[[${this.settings.lastBasePath}]]`;
		}
		this.inputEl.focus();
		this.inputEl.select();
		void this.load(true);
	}

	onClose(): void {
		this.contentEl.empty();
	}

	/** Resolves the input, reads the base, and repaints. */
	private async load(preferSaved: boolean): Promise<void> {
		const token = ++this.loadToken;
		const link = resolveBaseLink(this.app, this.inputEl.value);

		if (!link.file) {
			this.base = null;
			this.parsed = null;
			this.spec = null;
			this.loadError = this.inputEl.value.trim() ? "No base file matches that link." : null;
			this.refresh();
			return;
		}

		const sameBase = this.base?.path === link.file.path;
		this.base = link.file;

		if (!sameBase || this.parsed === null) {
			const content = await readBase(this.app, link.file);
			if (token !== this.loadToken) return;
			this.parsed = content.parsed;
			this.spec = readBaseSpec(content.parsed);
			this.loadError = content.error ?? null;
		}

		const views = this.spec?.views ?? [];
		const saved = preferSaved ? this.settings.lastViews[link.file.path] : undefined;
		const wanted = [link.view, sameBase ? this.viewName : null, saved].find(
			(name) => name && views.some((v) => v.name === name),
		);
		this.viewName = wanted ?? (views.length ? views[0].name : null);

		this.refresh();
	}

	private entry(): EntrySpec | null {
		if (!this.base || !this.parsed) return null;
		return deriveEntry(this.parsed, this.viewName);
	}

	private refresh(): void {
		const views = this.spec?.views ?? [];
		this.viewSetting.setDesc(
			views.length ? "Its filters decide the properties." : "Pick a base to choose a view.",
		);

		const select = this.viewDropdown.selectEl;
		select.empty();
		for (const view of views) {
			select.createEl("option", { value: view.name, text: `${view.name}  (${view.type})` });
		}
		select.disabled = views.length === 0;
		if (this.viewName) select.value = this.viewName;

		this.renderPreview();
		if (this.createButton) this.createButton.disabled = this.entry() === null;
	}

	private renderPreview(): void {
		const el = this.previewEl;
		el.empty();

		const problems = [...(this.spec?.errors ?? [])];
		if (this.loadError) problems.unshift(this.loadError);
		for (const problem of problems) el.createDiv({ cls: "bb-problem", text: problem });

		const spec = this.entry();
		if (!spec || !this.base) return;

		const folder = targetFolder(spec, this.base, this.settings);
		el.createDiv({ cls: "bb-path", text: `${folder ? folder + "/" : ""}${this.parts.title}.md` });

		const front = formatFrontmatter(spec.props, spec.tags);
		el.createEl("pre", {
			cls: "bb-front",
			text: front ? front.trim() : "no properties — this view filters on nothing",
		});

		if (spec.folder === null) {
			el.createDiv({
				cls: "bb-note",
				text: "This base has no folder filter — using the fallback folder from settings.",
			});
		}
		for (const filter of spec.unsupported) {
			el.createDiv({ cls: "bb-note", text: `not auto-filled: ${filter}` });
		}
	}

	private submit(): void {
		const spec = this.entry();
		if (!spec || !this.base) return;

		this.close();
		this.onChoose({
			base: this.base,
			viewName: this.viewName,
			folder: targetFolder(spec, this.base, this.settings),
			spec,
		});
	}
}

/** Inline suggestions over the vault's .base files. */
class BaseFileSuggest extends AbstractInputSuggest<TFile> {
	isOpen = false;

	constructor(app: App, inputEl: HTMLInputElement, onPick: (file: TFile) => void) {
		super(app, inputEl);
		this.onSelect((file) => {
			onPick(file);
			this.close();
		});
	}

	open(): void {
		super.open();
		this.isOpen = true;
	}

	close(): void {
		super.close();
		this.isOpen = false;
	}

	getSuggestions(query: string): TFile[] {
		const needle = query.toLowerCase().replace(/[[\]!|#]/g, "").trim();
		const files = listBaseFiles(this.app);
		if (!needle) return files;
		return files.filter((f) => f.path.toLowerCase().includes(needle) || f.basename.toLowerCase().includes(needle));
	}

	renderSuggestion(file: TFile, el: HTMLElement): void {
		el.createDiv({ text: file.basename });
		el.createDiv({ cls: "bb-suggest-path", text: file.path });
	}
}
