// Reads a parsed .base file (plain object, YAML already parsed by the caller) and
// works out where an entry must live and which properties it must carry to show up
// in a given view. Obsidian-free so the rules can be tested headlessly.

import { BaseSpec, BaseView, DerivedProp, EntrySpec, PropValue } from "./types";

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** View list of a base, in file order. */
export function readBaseSpec(parsed: unknown): BaseSpec {
	const errors: string[] = [];
	const views: BaseView[] = [];

	if (!isRecord(parsed)) {
		errors.push("This base file is empty or not valid YAML.");
		return { views, errors };
	}

	const raw = parsed.views;
	if (!Array.isArray(raw)) {
		errors.push("This base file declares no views.");
		return { views, errors };
	}

	for (let i = 0; i < raw.length; i++) {
		const v = raw[i];
		if (!isRecord(v)) continue;
		const type = typeof v.type === "string" ? v.type : "table";
		const name = typeof v.name === "string" && v.name.trim() ? v.name : `View ${i + 1}`;
		views.push({ name, type });
	}
	if (views.length === 0) errors.push("This base file declares no views.");
	return { views, errors };
}

/**
 * Folder + properties an entry needs for `viewName` (base-level filters plus that
 * view's own filters). Only `and` branches are walked: an `or`/`not` branch has no
 * single set of values that satisfies it, so those are reported instead of guessed.
 */
export function deriveEntry(parsed: unknown, viewName: string | null): EntrySpec {
	const ctx: Ctx = { folder: null, props: [], tags: [], unsupported: [] };
	if (!isRecord(parsed)) return ctx;

	walk(parsed.filters, ctx);

	if (viewName !== null && Array.isArray(parsed.views)) {
		for (const v of parsed.views) {
			if (isRecord(v) && v.name === viewName) {
				walk(v.filters, ctx);
				break;
			}
		}
	}
	return ctx;
}

type Ctx = EntrySpec;

function walk(node: unknown, ctx: Ctx): void {
	if (node === undefined || node === null) return;

	if (typeof node === "string") {
		statement(node, ctx);
		return;
	}
	// A bare list of statements is an implicit "and".
	if (Array.isArray(node)) {
		for (const n of node) walk(n, ctx);
		return;
	}
	if (!isRecord(node)) return;

	if ("and" in node) walk(node.and, ctx);
	if ("or" in node) note(ctx, `or(${describe(node.or)})`);
	if ("not" in node) note(ctx, `not(${describe(node.not)})`);
}

function describe(node: unknown): string {
	if (typeof node === "string") return node;
	if (Array.isArray(node)) return node.map(describe).join(", ");
	if (isRecord(node)) {
		return Object.keys(node)
			.map((k) => `${k}(${describe(node[k])})`)
			.join(", ");
	}
	return String(node);
}

function note(ctx: Ctx, text: string): void {
	if (!ctx.unsupported.includes(text)) ctx.unsupported.push(text);
}

function setProp(ctx: Ctx, key: string, value: PropValue, from: string): void {
	const prop: DerivedProp = { key, value, from };
	const at = ctx.props.findIndex((p) => p.key === key);
	// A view filter is more specific than a base filter, so a later statement wins —
	// but it keeps the position of the first one so the preview order stays stable.
	if (at === -1) ctx.props.push(prop);
	else ctx.props[at] = prop;
}

const IN_FOLDER = /^file\.inFolder\(\s*(".*?"|'.*?')\s*\)$/;
const HAS_TAG = /^file\.hasTag\(\s*(".*?"|'.*?')\s*\)$/;
const IS_EMPTY = /^(.+?)\.isEmpty\(\)$/;
const IS_NOT_EMPTY = /^(.+?)\.isNotEmpty\(\)$/;
const COMPARE = /^(.+?)\s*(==|!=)\s*(.+)$/;

/** One filter line, e.g. `Done != true`. */
function statement(raw: string, ctx: Ctx): void {
	const s = raw.trim();
	if (!s) return;

	const folder = IN_FOLDER.exec(s);
	if (folder) {
		// First folder wins: a base-level folder is the one the view lives in.
		if (ctx.folder === null) ctx.folder = unquote(folder[1]).replace(/^\/+|\/+$/g, "");
		return;
	}

	const tag = HAS_TAG.exec(s);
	if (tag) {
		const t = unquote(tag[1]).replace(/^#/, "");
		if (t && !ctx.tags.includes(t)) ctx.tags.push(t);
		return;
	}

	const empty = IS_EMPTY.exec(s);
	if (empty) {
		const key = propKey(empty[1]);
		if (key) setProp(ctx, key, null, s);
		else note(ctx, s);
		return;
	}

	if (IS_NOT_EMPTY.test(s)) {
		// Needs *some* value, and we have no way to invent a sensible one.
		note(ctx, s);
		return;
	}

	const cmp = COMPARE.exec(s);
	if (cmp) {
		const key = propKey(cmp[1]);
		const value = literal(cmp[3]);
		if (key === null || value === undefined) {
			note(ctx, s);
			return;
		}
		if (cmp[2] === "==") {
			setProp(ctx, key, value, s);
		} else if (value === true) {
			setProp(ctx, key, false, s);
		} else if (value === false) {
			setProp(ctx, key, true, s);
		} else if (value === null) {
			note(ctx, s); // "must not be empty" — same problem as isNotEmpty().
		}
		// Any other `!=` is already satisfied by simply not writing the property.
		return;
	}

	note(ctx, s);
}

/** `note["Read Date"]`, `note.Prio` and bare `Prio` all name a note property. */
function propKey(raw: string): string | null {
	const s = raw.trim();

	const bracket = /^note\[\s*(".*?"|'.*?')\s*\]$/.exec(s);
	if (bracket) return unquote(bracket[1]);

	const dotted = /^note\.(.+)$/.exec(s);
	if (dotted) return dotted[1].trim() || null;

	// `file.*` and `formula.*` are computed — not something frontmatter can set.
	if (/^(file|formula)\./.test(s)) return null;

	return /^[^."'\[\]()]+$/.test(s) ? s : null;
}

function unquote(s: string): string {
	return s.slice(1, -1);
}

/** A scalar on the right-hand side of a comparison. `undefined` = not understood. */
function literal(raw: string): PropValue | undefined {
	const s = raw.trim();
	if (s === "true") return true;
	if (s === "false") return false;
	if (s === "null" || s === '""' || s === "''") return null;
	if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
	if (/^".*"$/.test(s) || /^'.*'$/.test(s)) return unquote(s);
	return undefined;
}
