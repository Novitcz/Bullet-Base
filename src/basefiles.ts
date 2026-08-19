// Finding and reading .base files. This is the Obsidian side of the base handling —
// everything it produces is plain data for baseparse.ts.

import { App, TFile, normalizePath, parseYaml } from "obsidian";

export interface BaseLink {
	/** The resolved base file, or null when nothing matched. */
	file: TFile | null;
	/** View name from a `#fragment`, if the link carried one. */
	view: string | null;
}

export interface BaseContent {
	parsed: unknown;
	error?: string;
}

/** Every .base file in the vault, sorted by path. */
export function listBaseFiles(app: App): TFile[] {
	return app.vault
		.getFiles()
		.filter((f) => f.extension === "base")
		.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Resolves whatever the user pasted into the prompt: `[[Todo.base]]`, `![[Todo.base#Daily]]`,
 * an `obsidian://open?...&file=...` URL, a vault path, or just a name.
 */
export function resolveBaseLink(app: App, input: string, sourcePath = ""): BaseLink {
	let text = input.trim();
	if (!text) return { file: null, view: null };

	const url = /^obsidian:\/\/[^\s]*[?&]file=([^&\s]+)/i.exec(text);
	if (url) {
		try {
			text = decodeURIComponent(url[1]);
		} catch {
			text = url[1];
		}
	}

	const link = /^!?\[\[([^\]]+)\]\]$/.exec(text);
	if (link) text = link[1];

	// Drop a display alias, then split off the view fragment.
	const pipe = text.indexOf("|");
	if (pipe !== -1) text = text.slice(0, pipe);

	let view: string | null = null;
	const hash = text.indexOf("#");
	if (hash !== -1) {
		view = text.slice(hash + 1).trim() || null;
		text = text.slice(0, hash);
	}
	text = text.trim().replace(/^\/+/, "");
	if (!text) return { file: null, view };

	return { file: findBase(app, text, sourcePath), view };
}

function findBase(app: App, name: string, sourcePath: string): TFile | null {
	const candidates = name.toLowerCase().endsWith(".base") ? [name] : [name + ".base", name];

	for (const candidate of candidates) {
		const direct = app.vault.getFileByPath(normalizePath(candidate));
		if (direct && direct.extension === "base") return direct;

		const linked = app.metadataCache.getFirstLinkpathDest(candidate, sourcePath);
		if (linked && linked.extension === "base") return linked;
	}

	// Last resort: match on file name, so "todo" finds "Efforts/Todo.base".
	const wanted = name.toLowerCase().replace(/\.base$/, "");
	const files = listBaseFiles(app);
	return files.find((f) => f.basename.toLowerCase() === wanted) ?? null;
}

/** Reads and parses a .base file. YAML problems come back as an error, never a throw. */
export async function readBase(app: App, file: TFile): Promise<BaseContent> {
	try {
		const text = await app.vault.cachedRead(file);
		return { parsed: parseYaml(text) };
	} catch (e) {
		const message = e instanceof Error ? e.message : String(e);
		return { parsed: null, error: `Could not read ${file.path}: ${message}` };
	}
}
