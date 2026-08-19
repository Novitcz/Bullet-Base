// Writes the entry note and rewrites the lines it came from.

import { App, Editor, EditorPosition, TFile, normalizePath } from "obsidian";
import { buildEntry } from "./entry";
import { SelectionParts } from "./selection";
import { BulletBaseSettings, DerivedProp, EntrySpec } from "./types";

export interface LineSelection {
	text: string;
	from: EditorPosition;
	to: EditorPosition;
}

/** The selected lines in full, or the cursor's line when nothing is selected. */
export function selectedLines(editor: Editor): LineSelection {
	const a = editor.getCursor("from");
	const b = editor.getCursor("to");

	let last = b.line;
	// Selecting whole lines downwards lands on column 0 of the line *after* the last one.
	if (last > a.line && b.ch === 0) last--;

	const from: EditorPosition = { line: a.line, ch: 0 };
	const to: EditorPosition = { line: last, ch: editor.getLine(last).length };
	return { text: editor.getRange(from, to), from, to };
}

/**
 * Where the entry goes: the base's own folder filter, else the configured fallback,
 * else next to the .base file.
 */
export function targetFolder(spec: EntrySpec, base: TFile, settings: BulletBaseSettings): string {
	if (spec.folder !== null) return trimFolder(spec.folder);

	const fallback = trimFolder(settings.fallbackFolder);
	if (fallback) return fallback;

	return trimFolder(base.parent?.path ?? "");
}

function trimFolder(folder: string): string {
	const trimmed = folder.trim().replace(/^\/+|\/+$/g, "");
	return trimmed === "." ? "" : trimmed;
}

export interface EntryRequest {
	/** Vault-relative folder; "" means the vault root. */
	folder: string;
	props: DerivedProp[];
	tags: string[];
	parts: SelectionParts;
	selection: LineSelection;
}

export async function createEntry(
	app: App,
	editor: Editor,
	req: EntryRequest,
	settings: BulletBaseSettings,
): Promise<TFile> {
	await ensureFolder(app, req.folder);

	const path = uniquePath(app, req.folder, req.parts.title);
	const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
	const file = await app.vault.create(path, buildEntry(req.props, req.tags, req.parts.body));

	rewriteSource(editor, req, name, settings.sourceAction);
	return file;
}

function rewriteSource(
	editor: Editor,
	req: EntryRequest,
	name: string,
	action: BulletBaseSettings["sourceAction"],
): void {
	if (action === "leave") return;

	const { from, to } = req.selection;

	if (action === "remove") {
		// Take the line break with it, otherwise an empty line is left behind.
		if (to.line + 1 <= editor.lastLine()) {
			editor.replaceRange("", from, { line: to.line + 1, ch: 0 });
		} else if (from.line > 0) {
			editor.replaceRange("", { line: from.line - 1, ch: editor.getLine(from.line - 1).length }, to);
		} else {
			editor.replaceRange("", from, to);
		}
		return;
	}

	const text = req.parts.prefix + `[[${name}]]`;
	editor.replaceRange(text, from, to);

	const lines = text.split("\n");
	editor.setCursor({ line: from.line + lines.length - 1, ch: lines[lines.length - 1].length });
}

/** Appends " 2", " 3", … the way Obsidian does when a name is taken. */
function uniquePath(app: App, folder: string, title: string): string {
	const stem = folder ? `${folder}/${title}` : title;
	let path = normalizePath(`${stem}.md`);
	for (let n = 2; app.vault.getAbstractFileByPath(path); n++) {
		path = normalizePath(`${stem} ${n}.md`);
	}
	return path;
}

async function ensureFolder(app: App, folder: string): Promise<void> {
	if (!folder) return;

	let path = "";
	for (const part of normalizePath(folder).split("/").filter(Boolean)) {
		path = path ? `${path}/${part}` : part;
		if (app.vault.getAbstractFileByPath(path)) continue;
		try {
			await app.vault.createFolder(path);
		} catch {
			// Another process got there first — the folder existing is all we need.
		}
	}
}
