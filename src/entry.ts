// Builds the text of the new note: derived frontmatter, then the body.
// Obsidian-free — the YAML written here is a handful of scalar/list shapes, so it is
// serialized directly rather than pulling the Obsidian API into the tested core.

import { DerivedProp, PropValue } from "./types";

export function buildEntry(props: DerivedProp[], tags: string[], body: string): string {
	const front = formatFrontmatter(props, tags);
	const text = body.trim() ? body.replace(/\s+$/, "") + "\n" : "";
	if (!front) return text;
	return front + (text ? "\n" + text : "");
}

export function formatFrontmatter(props: DerivedProp[], tags: string[]): string {
	const lines: string[] = [];

	const extra = tags.filter((t) => t.trim() !== "");
	for (const prop of props) {
		if (prop.key === "tags" && Array.isArray(prop.value)) {
			for (const t of prop.value) if (!extra.includes(t)) extra.push(t);
			continue;
		}
		lines.push(...entryLines(prop.key, prop.value));
	}
	if (extra.length) lines.push(...entryLines("tags", extra));

	if (lines.length === 0) return "";
	return "---\n" + lines.join("\n") + "\n---\n";
}

function entryLines(key: string, value: PropValue): string[] {
	const k = formatKey(key);
	if (Array.isArray(value)) {
		if (value.length === 0) return [`${k}:`];
		return [`${k}:`, ...value.map((v) => `  - ${formatScalar(v)}`)];
	}
	if (value === null) return [`${k}:`];
	return [`${k}: ${formatScalar(value)}`];
}

function formatKey(key: string): string {
	return /^[A-Za-z0-9_][A-Za-z0-9 _.\-/]*$/.test(key) ? key : JSON.stringify(key);
}

// Values that YAML would read as something other than a plain string. ISO dates are
// deliberately left unquoted so they stay date properties, as elsewhere in a vault.
const NEEDS_QUOTES = /^$|^[\s>|*&!%@`'"#[{,-]|[:#]\s|\s$|^(true|false|null|yes|no|on|off|~)$|^-?\d+(\.\d+)?$/i;

function formatScalar(value: string | number | boolean): string {
	if (typeof value !== "string") return String(value);
	return NEEDS_QUOTES.test(value) ? JSON.stringify(value) : value;
}
