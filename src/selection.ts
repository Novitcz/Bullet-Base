// Turns the selected lines into a title (the note's filename) and a body.
// Obsidian-free.

export interface SelectionParts {
	/** Filename-safe title, taken from the first non-empty line. */
	title: string;
	/** The remaining lines, dedented. */
	body: string;
	/** Blank lines + indent + list marker of the title line, reused for the wikilink. */
	prefix: string;
	error?: string;
}

// indent, then an optional list bullet / ordered marker / checkbox / heading / quote.
const LINE = /^([ \t]*)((?:[-*+]|\d+[.)])[ \t]+(?:\[[^\]]\][ \t]+)?|#{1,6}[ \t]+|>[ \t]+)?(.*)$/;
const CHECKBOX = /(\[[^\]]\][ \t]+)$/;

/** Characters Obsidian rejects in file names, plus the ones that break wikilinks. */
const ILLEGAL = /[\\/:*?"<>|#^[\]]/g;
const MAX_TITLE = 100;

export function parseSelection(text: string): SelectionParts {
	const empty: SelectionParts = { title: "", body: "", prefix: "" };

	const lines = text.replace(/\r\n?/g, "\n").split("\n");
	while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();

	let first = 0;
	while (first < lines.length && lines[first].trim() === "") first++;
	if (first >= lines.length) return { ...empty, error: "Nothing to convert — the selection is empty." };

	const lead = "\n".repeat(first);
	const m = LINE.exec(lines[first]);
	// The regex matches any line, but keep TypeScript honest.
	const indent = m ? m[1] : "";
	const marker = m ? m[2] ?? "" : "";
	const rest = m ? m[3] : lines[first];

	const title = sanitizeTitle(rest);
	if (!title) return { ...empty, error: `Cannot make a note name out of "${rest.trim()}".` };

	// A checkbox becomes the entry's own property, so the link is left as a plain bullet.
	const prefix = lead + indent + marker.replace(CHECKBOX, "");

	return { title, body: dedent(lines.slice(first + 1)), prefix };
}

function sanitizeTitle(raw: string): string {
	let s = raw.trim();

	// [[Note]] / [[Note|alias]] → the text a reader sees.
	const link = /^!?\[\[([^\]]+)\]\]$/.exec(s);
	if (link) {
		const parts = link[1].split("|");
		s = (parts[1] ?? parts[0]).trim();
	}

	// Peel emphasis / code wrappers: **bold**, *it*, _it_, `code`, ==highlight==.
	let previous: string;
	do {
		previous = s;
		s = s.replace(/^(\*\*|==|__|\*|_|`)(.+)\1$/, "$2").trim();
	} while (s !== previous);

	s = s.replace(ILLEGAL, " ").replace(/\s+/g, " ").trim();
	s = s.replace(/^\.+/, "").replace(/[.\s]+$/, "").trim();
	if (s.length > MAX_TITLE) s = s.slice(0, MAX_TITLE).trim();
	return s;
}

/** Drops the shared leading whitespace so the body reads naturally in its own note. */
function dedent(lines: string[]): string {
	const filled = lines.filter((l) => l.trim() !== "");
	if (filled.length === 0) return "";

	let common = Infinity;
	for (const line of filled) {
		const ws = /^[ \t]*/.exec(line)![0];
		if (ws.length < common) common = ws.length;
	}
	if (!isFinite(common) || common === 0) return lines.join("\n");
	return lines.map((l) => (l.trim() === "" ? "" : l.slice(common))).join("\n");
}
