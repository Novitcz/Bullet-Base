// Minimal stand-ins for the bits of the Obsidian editor/vault that create.ts touches.

export interface Pos {
	line: number;
	ch: number;
}

export class FakeEditor {
	lines: string[];
	from: Pos;
	to: Pos;
	cursor: Pos = { line: 0, ch: 0 };

	constructor(text: string, from: Pos, to: Pos) {
		this.lines = text.split("\n");
		this.from = from;
		this.to = to;
	}

	getCursor(which: "from" | "to"): Pos {
		return which === "from" ? this.from : this.to;
	}

	getLine(line: number): string {
		return this.lines[line] ?? "";
	}

	lastLine(): number {
		return this.lines.length - 1;
	}

	getRange(from: Pos, to: Pos): string {
		const text = this.lines.join("\n");
		return text.slice(this.offset(from), this.offset(to));
	}

	replaceRange(replacement: string, from: Pos, to: Pos): void {
		const text = this.lines.join("\n");
		const next = text.slice(0, this.offset(from)) + replacement + text.slice(this.offset(to));
		this.lines = next.split("\n");
	}

	setCursor(pos: Pos): void {
		this.cursor = pos;
	}

	text(): string {
		return this.lines.join("\n");
	}

	private offset(pos: Pos): number {
		let n = 0;
		for (let i = 0; i < pos.line; i++) n += this.lines[i].length + 1;
		return n + pos.ch;
	}
}

export interface FakeTFile {
	path: string;
	basename: string;
	extension: string;
	parent: { path: string } | null;
}

export class FakeVault {
	files = new Map<string, string>();
	folders = new Set<string>();
	baseFiles: FakeTFile[] = [];

	/** Registers a .base file so it can be listed and resolved. */
	addBase(path: string): FakeTFile {
		const slash = path.lastIndexOf("/");
		const file: FakeTFile = {
			path,
			basename: path.slice(slash + 1).replace(/\.base$/, ""),
			extension: "base",
			parent: { path: slash === -1 ? "/" : path.slice(0, slash) },
		};
		this.baseFiles.push(file);
		return file;
	}

	getFiles(): FakeTFile[] {
		return [...this.baseFiles];
	}

	getAbstractFileByPath(path: string): unknown {
		return this.files.has(path) || this.folders.has(path) ? { path } : null;
	}

	getFileByPath(path: string): unknown {
		const base = this.baseFiles.find((f) => f.path === path);
		if (base) return base;
		return this.files.has(path) ? { path } : null;
	}

	async createFolder(path: string): Promise<unknown> {
		if (this.folders.has(path)) throw new Error("Folder already exists.");
		this.folders.add(path);
		return { path };
	}

	async create(path: string, data: string): Promise<unknown> {
		if (this.files.has(path)) throw new Error("File already exists.");
		this.files.set(path, data);
		const slash = path.lastIndexOf("/");
		return { path, basename: path.slice(slash + 1).replace(/\.md$/, "") };
	}
}

export function fakeApp(vault: FakeVault): unknown {
	return {
		vault,
		metadataCache: {
			// Roughly what Obsidian does: match on path, or on file name with or without
			// its extension.
			getFirstLinkpathDest(linkpath: string): FakeTFile | null {
				const wanted = linkpath.toLowerCase();
				return (
					vault.baseFiles.find(
						(f) =>
							f.path.toLowerCase() === wanted ||
							`${f.basename}.${f.extension}`.toLowerCase() === wanted ||
							f.basename.toLowerCase() === wanted,
					) ?? null
				);
			},
		},
	};
}
