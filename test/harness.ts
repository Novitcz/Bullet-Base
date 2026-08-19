// Headless checks for the base/selection/entry core (no Obsidian, no DOM).
// Run with: npm test

import { readBaseSpec, deriveEntry } from "../src/baseparse";
import { parseSelection } from "../src/selection";
import { buildEntry, formatFrontmatter } from "../src/entry";
import { listBaseFiles, resolveBaseLink } from "../src/basefiles";
import { createEntry, selectedLines, targetFolder } from "../src/create";
import { BulletBaseSettings, DEFAULT_SETTINGS, DerivedProp } from "../src/types";
import { FakeEditor, FakeVault, fakeApp } from "./fakes";
import type { App, Editor, TFile } from "obsidian";

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = ""): void {
	if (cond) {
		passed++;
		console.log(`  ok   ${name}`);
	} else {
		failed++;
		console.error(`  FAIL ${name}${detail ? "  — " + detail : ""}`);
	}
}

function value(props: DerivedProp[], key: string): unknown {
	const hit = props.find((p) => p.key === key);
	return hit ? hit.value : "<missing>";
}

// Shapes taken from real bases in a vault.
const TODO = {
	filters: { and: ['file.inFolder("Efforts/Backlog")'] },
	views: [
		{ type: "table", name: "Daily", filters: { and: ["Done != true"] } },
		{ type: "table", name: "TableAll" },
		{ type: "list", name: "View" },
	],
};

const CLIPS = {
	views: [{ type: "table", name: "Table", filters: { and: ['file.hasTag("clippings")'] } }],
};

const GROCERIES = {
	filters: { and: ['file.inFolder("Atlas/FoodGrocery/Grocery")'] },
	views: [
		{ type: "table", name: "Groceries_All" },
		{ type: "table", name: "Shopping", filters: { and: ["AddToList == true", "Shop != true"] } },
	],
};

const BOOKS = {
	filters: { and: ['file.inFolder("Atlas/Books")'] },
	views: [
		{ type: "cards", name: "Read" },
		{ type: "cards", name: "ToRead", filters: { and: ['note["Read Date"].isEmpty()'] } },
	],
};

// 1. Views are listed in file order, with their type.
{
	const spec = readBaseSpec(TODO);
	check("three views read", spec.views.length === 3, String(spec.views.length));
	check("first view is Daily/table", spec.views[0].name === "Daily" && spec.views[0].type === "table");
	check("no errors on a valid base", spec.errors.length === 0, spec.errors.join("; "));

	const broken = readBaseSpec({ filters: { and: [] } });
	check("a base without views reports an error", broken.errors.length === 1, broken.errors.join("; "));
	check("non-object input reports an error", readBaseSpec(null).errors.length === 1);
}

// 2. Base folder + the view's own filters.
{
	const daily = deriveEntry(TODO, "Daily");
	check("folder comes from file.inFolder", daily.folder === "Efforts/Backlog", String(daily.folder));
	check("Done != true → Done: false", value(daily.props, "Done") === false, JSON.stringify(daily.props));
	check("nothing unsupported in Todo/Daily", daily.unsupported.length === 0, daily.unsupported.join("; "));

	const all = deriveEntry(TODO, "TableAll");
	check("a view without filters derives no props", all.props.length === 0, JSON.stringify(all.props));
	check("but still gets the base folder", all.folder === "Efforts/Backlog");

	const none = deriveEntry(TODO, null);
	check("no view selected → base filters only", none.props.length === 0 && none.folder === "Efforts/Backlog");
}

// 3. Tags, equality and emptiness.
{
	const clips = deriveEntry(CLIPS, "Table");
	check("hasTag → tag", clips.tags.length === 1 && clips.tags[0] === "clippings", clips.tags.join(","));
	check("no folder filter → null folder", clips.folder === null, String(clips.folder));

	const shopping = deriveEntry(GROCERIES, "Shopping");
	check("AddToList == true → true", value(shopping.props, "AddToList") === true);
	check("Shop != true → false", value(shopping.props, "Shop") === false);
	check("props keep filter order", shopping.props.map((p) => p.key).join(",") === "AddToList,Shop");

	const toread = deriveEntry(BOOKS, "ToRead");
	check('note["Read Date"].isEmpty() → empty key', value(toread.props, "Read Date") === null, JSON.stringify(toread.props));
}

// 4. Property reference forms and literals.
{
	const spec = deriveEntry(
		{
			filters: {
				and: [
					"note.Prio == 1",
					'note["Read Date"] == "2026-01-01"',
					"Rating == 4.5",
					'Status != "done"',
					"Flag != false",
				],
			},
		},
		null,
	);
	check("note.X reference", value(spec.props, "Prio") === 1);
	check('note["X"] reference', value(spec.props, "Read Date") === "2026-01-01");
	check("float literal", value(spec.props, "Rating") === 4.5);
	check("!= on a string is satisfied by absence", value(spec.props, "Status") === "<missing>");
	check("Flag != false → true", value(spec.props, "Flag") === true);
}

// 5. Filters that cannot be satisfied are reported, never guessed.
{
	const spec = deriveEntry(
		{
			filters: {
				and: [
					'file.inFolder("Inbox")',
					"Prio > 2",
					"Topics.isNotEmpty()",
					"file.name == \"x\"",
					{ or: ['file.hasTag("a")', 'file.hasTag("b")'] },
				],
			},
		},
		null,
	);
	check("folder still found alongside odd filters", spec.folder === "Inbox");
	check("no properties invented", spec.props.length === 0, JSON.stringify(spec.props));
	check("four statements reported", spec.unsupported.length === 4, spec.unsupported.join(" | "));
	check("or branch is described", spec.unsupported.some((u) => u.startsWith("or(")), spec.unsupported.join(" | "));
	check("file.name is not treated as a property", spec.unsupported.some((u) => u.includes("file.name")));
}

// 6. Selection → title, body, prefix.
{
	const one = parseSelection("- [ ] Fix the deck");
	check("checkbox stripped from title", one.title === "Fix the deck", one.title);
	check("checkbox dropped from the link prefix", one.prefix === "- ", JSON.stringify(one.prefix));
	check("single line has no body", one.body === "", JSON.stringify(one.body));

	const many = parseSelection("  - Fix the deck\n    - order boards\n    - rent saw\n");
	check("title from the first line", many.title === "Fix the deck", many.title);
	check("indent kept in the prefix", many.prefix === "  - ", JSON.stringify(many.prefix));
	check("body is dedented", many.body === "- order boards\n- rent saw", JSON.stringify(many.body));

	const heading = parseSelection("## Project kickoff\n\nsome text");
	check("heading marker kept", heading.prefix === "## ", JSON.stringify(heading.prefix));
	check("blank line survives in the body", heading.body === "\nsome text", JSON.stringify(heading.body));

	const plain = parseSelection("Just a line");
	check("plain line has an empty prefix", plain.prefix === "", JSON.stringify(plain.prefix));

	const numbered = parseSelection("1. First thing");
	check("ordered list marker kept", numbered.prefix === "1. " && numbered.title === "First thing");
}

// 7. Title cleanup.
{
	check("illegal characters removed", parseSelection("- Meet: Bob/Alice?").title === "Meet Bob Alice");
	check("wikilink unwrapped", parseSelection("- [[Existing note]]").title === "Existing note");
	check("wikilink alias wins", parseSelection("- [[note|Nice name]]").title === "Nice name");
	check("bold stripped", parseSelection("- **Urgent thing**").title === "Urgent thing");
	check("blank selection errors", parseSelection("\n\n").error !== undefined);
	check("marker-only selection errors", parseSelection("- ").error !== undefined);
	check("leading blank lines kept in the prefix", parseSelection("\n- Thing").prefix === "\n- ");
	check("long titles are cut", parseSelection("x".repeat(200)).title.length === 100);
}

// 8. Frontmatter + note text.
{
	const props: DerivedProp[] = [
		{ key: "Done", value: false, from: "Done != true" },
		{ key: "Read Date", value: null, from: "isEmpty" },
		{ key: "Prio", value: 1, from: "Prio == 1" },
		{ key: "Status", value: "in progress", from: 'Status == "in progress"' },
	];
	const front = formatFrontmatter(props, ["clippings"]);
	check(
		"frontmatter shape",
		front === "---\nDone: false\nRead Date:\nPrio: 1\nStatus: in progress\ntags:\n  - clippings\n---\n",
		JSON.stringify(front),
	);
	check("no props, no frontmatter", formatFrontmatter([], []) === "");
	check(
		"strings that YAML would misread are quoted",
		formatFrontmatter([{ key: "N", value: "true", from: "" }], []) === '---\nN: "true"\n---\n',
		formatFrontmatter([{ key: "N", value: "true", from: "" }], []),
	);
	check(
		"ISO dates stay dates",
		formatFrontmatter([{ key: "Deadline", value: "2026-01-01", from: "" }], []) === "---\nDeadline: 2026-01-01\n---\n",
	);

	const note = buildEntry([{ key: "Done", value: false, from: "" }], [], "- order boards\n");
	check("body follows a blank line", note === "---\nDone: false\n---\n\n- order boards\n", JSON.stringify(note));
	check("no frontmatter and no body → empty note", buildEntry([], [], "  \n") === "");
	check("body only", buildEntry([], [], "text") === "text\n");
}

// 9. Whatever the user pastes into the prompt has to find the base.
{
	const vault = new FakeVault();
	vault.addBase("Efforts/Todo.base");
	vault.addBase("Clips.base");
	const app = fakeApp(vault) as unknown as App;

	const resolve = (input: string) => {
		const link = resolveBaseLink(app, input);
		return { path: link.file ? (link.file as unknown as { path: string }).path : null, view: link.view };
	};

	check("wikilink", resolve("[[Todo.base]]").path === "Efforts/Todo.base", JSON.stringify(resolve("[[Todo.base]]")));
	check("embed with a view fragment", JSON.stringify(resolve("![[Todo.base#Daily]]")) === JSON.stringify({ path: "Efforts/Todo.base", view: "Daily" }), JSON.stringify(resolve("![[Todo.base#Daily]]")));
	check("alias is dropped", resolve("[[Todo.base|My todos]]").path === "Efforts/Todo.base");
	check("vault path", resolve("Efforts/Todo.base").path === "Efforts/Todo.base");
	check("obsidian url", resolve("obsidian://open?vault=RVault&file=Efforts%2FTodo.base").path === "Efforts/Todo.base");
	check("bare name, no extension", resolve("todo").path === "Efforts/Todo.base");
	check("root-level base", resolve("[[Clips.base]]").path === "Clips.base");
	check("unknown base resolves to nothing", resolve("[[Nope.base]]").path === null);
	check("empty input resolves to nothing", resolve("   ").path === null);
	check("base files are listed sorted", listBaseFiles(app).map((f) => f.path).join(",") === "Clips.base,Efforts/Todo.base");
}

// 10. Selection expansion, note creation and the rewrite of the source lines.
async function editorChecks(): Promise<void> {
	const settings: BulletBaseSettings = { ...DEFAULT_SETTINGS };
	const doc = "# Notes\n\n  - Fix the deck\n    - order boards\n    - rent saw\n\ntail\n";

	// The cursor sitting on a line, nothing selected.
	{
		const editor = new FakeEditor(doc, { line: 2, ch: 6 }, { line: 2, ch: 6 });
		const sel = selectedLines(editor as unknown as Editor);
		check("cursor line is taken whole", sel.text === "  - Fix the deck", JSON.stringify(sel.text));
		check("range starts at column 0", sel.from.ch === 0 && sel.to.ch === 16);
	}

	// Shift+down selects up to column 0 of the following line.
	{
		const editor = new FakeEditor(doc, { line: 2, ch: 0 }, { line: 5, ch: 0 });
		const sel = selectedLines(editor as unknown as Editor);
		check("trailing line-start is not counted as a line", sel.to.line === 4, String(sel.to.line));
		check(
			"three lines selected",
			sel.text === "  - Fix the deck\n    - order boards\n    - rent saw",
			JSON.stringify(sel.text),
		);
	}

	// The whole thing: three lines → one entry, source collapsed to a link.
	{
		const vault = new FakeVault();
		const editor = new FakeEditor(doc, { line: 2, ch: 0 }, { line: 4, ch: 14 });
		const selection = selectedLines(editor as unknown as Editor);
		const parts = parseSelection(selection.text);
		const spec = deriveEntry(TODO, "Daily");

		const file = (await createEntry(
			fakeApp(vault) as unknown as App,
			editor as unknown as Editor,
			{ folder: spec.folder!, props: spec.props, tags: spec.tags, parts, selection },
			settings,
		)) as unknown as { path: string };

		check("note lands in the base folder", file.path === "Efforts/Backlog/Fix the deck.md", file.path);
		check(
			"note content",
			vault.files.get(file.path) === "---\nDone: false\n---\n\n- order boards\n- rent saw\n",
			JSON.stringify(vault.files.get(file.path)),
		);
		check(
			"source lines collapse to a link, indent kept",
			editor.text() === "# Notes\n\n  - [[Fix the deck]]\n\ntail\n",
			JSON.stringify(editor.text()),
		);
		check("folders created as needed", vault.folders.has("Efforts") && vault.folders.has("Efforts/Backlog"));
		check("cursor left after the link", editor.cursor.line === 2 && editor.cursor.ch === 20, JSON.stringify(editor.cursor));
	}

	// A name that is taken gets a numbered suffix, like Obsidian's own.
	{
		const vault = new FakeVault();
		vault.files.set("Inbox/Fix the deck.md", "older");
		vault.files.set("Inbox/Fix the deck 2.md", "older still");
		const editor = new FakeEditor("- Fix the deck\n", { line: 0, ch: 0 }, { line: 0, ch: 0 });
		const selection = selectedLines(editor as unknown as Editor);
		const parts = parseSelection(selection.text);

		const file = (await createEntry(
			fakeApp(vault) as unknown as App,
			editor as unknown as Editor,
			{ folder: "Inbox", props: [], tags: [], parts, selection },
			settings,
		)) as unknown as { path: string };

		check("collision suffix", file.path === "Inbox/Fix the deck 3.md", file.path);
		check("link points at the note actually created", editor.text().startsWith("- [[Fix the deck 3]]"), editor.text());
	}

	// The other two source actions.
	{
		const vault = new FakeVault();
		const editor = new FakeEditor("a\n- Fix the deck\nb\n", { line: 1, ch: 0 }, { line: 1, ch: 0 });
		const selection = selectedLines(editor as unknown as Editor);
		const parts = parseSelection(selection.text);
		await createEntry(
			fakeApp(vault) as unknown as App,
			editor as unknown as Editor,
			{ folder: "", props: [], tags: [], parts, selection },
			{ ...settings, sourceAction: "remove" },
		);
		check("remove takes the line break too", editor.text() === "a\nb\n", JSON.stringify(editor.text()));
		check("root folder note", vault.files.has("Fix the deck.md"), [...vault.files.keys()].join(","));
	}
	{
		const vault = new FakeVault();
		const editor = new FakeEditor("- Fix the deck\n", { line: 0, ch: 0 }, { line: 0, ch: 0 });
		const selection = selectedLines(editor as unknown as Editor);
		const parts = parseSelection(selection.text);
		await createEntry(
			fakeApp(vault) as unknown as App,
			editor as unknown as Editor,
			{ folder: "", props: [], tags: [], parts, selection },
			{ ...settings, sourceAction: "leave" },
		);
		check("leave keeps the source untouched", editor.text() === "- Fix the deck\n", JSON.stringify(editor.text()));
	}

	// Fallback folder when the base has no file.inFolder filter.
	{
		const clips = deriveEntry(CLIPS, "Table");
		const base = { path: "Clips.base", parent: { path: "/" } } as unknown as TFile;
		check("falls back to the base's own folder", targetFolder(clips, base, settings) === "");
		check(
			"the setting wins when set",
			targetFolder(clips, base, { ...settings, fallbackFolder: "/Inbox/" }) === "Inbox",
			targetFolder(clips, base, { ...settings, fallbackFolder: "/Inbox/" }),
		);
		const nested = { path: "Atlas/Books.base", parent: { path: "Atlas" } } as unknown as TFile;
		check("otherwise next to the .base file", targetFolder(clips, nested, settings) === "Atlas");
	}
}

void editorChecks().then(() => {
	console.log(`\n${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
});
