"use strict";

// src/baseparse.ts
function isRecord(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function readBaseSpec(parsed) {
  const errors = [];
  const views = [];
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
    if (!isRecord(v))
      continue;
    const type = typeof v.type === "string" ? v.type : "table";
    const name = typeof v.name === "string" && v.name.trim() ? v.name : `View ${i + 1}`;
    views.push({ name, type });
  }
  if (views.length === 0)
    errors.push("This base file declares no views.");
  return { views, errors };
}
function deriveEntry(parsed, viewName) {
  const ctx = { folder: null, props: [], tags: [], unsupported: [] };
  if (!isRecord(parsed))
    return ctx;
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
function walk(node, ctx) {
  if (node === void 0 || node === null)
    return;
  if (typeof node === "string") {
    statement(node, ctx);
    return;
  }
  if (Array.isArray(node)) {
    for (const n of node)
      walk(n, ctx);
    return;
  }
  if (!isRecord(node))
    return;
  if ("and" in node)
    walk(node.and, ctx);
  if ("or" in node)
    note(ctx, `or(${describe(node.or)})`);
  if ("not" in node)
    note(ctx, `not(${describe(node.not)})`);
}
function describe(node) {
  if (typeof node === "string")
    return node;
  if (Array.isArray(node))
    return node.map(describe).join(", ");
  if (isRecord(node)) {
    return Object.keys(node).map((k) => `${k}(${describe(node[k])})`).join(", ");
  }
  return String(node);
}
function note(ctx, text) {
  if (!ctx.unsupported.includes(text))
    ctx.unsupported.push(text);
}
function setProp(ctx, key, value2, from) {
  const prop = { key, value: value2, from };
  const at = ctx.props.findIndex((p) => p.key === key);
  if (at === -1)
    ctx.props.push(prop);
  else
    ctx.props[at] = prop;
}
var IN_FOLDER = /^file\.inFolder\(\s*(".*?"|'.*?')\s*\)$/;
var HAS_TAG = /^file\.hasTag\(\s*(".*?"|'.*?')\s*\)$/;
var IS_EMPTY = /^(.+?)\.isEmpty\(\)$/;
var IS_NOT_EMPTY = /^(.+?)\.isNotEmpty\(\)$/;
var COMPARE = /^(.+?)\s*(==|!=)\s*(.+)$/;
function statement(raw, ctx) {
  const s = raw.trim();
  if (!s)
    return;
  const folder = IN_FOLDER.exec(s);
  if (folder) {
    if (ctx.folder === null)
      ctx.folder = unquote(folder[1]).replace(/^\/+|\/+$/g, "");
    return;
  }
  const tag = HAS_TAG.exec(s);
  if (tag) {
    const t = unquote(tag[1]).replace(/^#/, "");
    if (t && !ctx.tags.includes(t))
      ctx.tags.push(t);
    return;
  }
  const empty = IS_EMPTY.exec(s);
  if (empty) {
    const key = propKey(empty[1]);
    if (key)
      setProp(ctx, key, null, s);
    else
      note(ctx, s);
    return;
  }
  if (IS_NOT_EMPTY.test(s)) {
    note(ctx, s);
    return;
  }
  const cmp = COMPARE.exec(s);
  if (cmp) {
    const key = propKey(cmp[1]);
    const value2 = literal(cmp[3]);
    if (key === null || value2 === void 0) {
      note(ctx, s);
      return;
    }
    if (cmp[2] === "==") {
      setProp(ctx, key, value2, s);
    } else if (value2 === true) {
      setProp(ctx, key, false, s);
    } else if (value2 === false) {
      setProp(ctx, key, true, s);
    } else if (value2 === null) {
      note(ctx, s);
    }
    return;
  }
  note(ctx, s);
}
function propKey(raw) {
  const s = raw.trim();
  const bracket = /^note\[\s*(".*?"|'.*?')\s*\]$/.exec(s);
  if (bracket)
    return unquote(bracket[1]);
  const dotted = /^note\.(.+)$/.exec(s);
  if (dotted)
    return dotted[1].trim() || null;
  if (/^(file|formula)\./.test(s))
    return null;
  return /^[^."'\[\]()]+$/.test(s) ? s : null;
}
function unquote(s) {
  return s.slice(1, -1);
}
function literal(raw) {
  const s = raw.trim();
  if (s === "true")
    return true;
  if (s === "false")
    return false;
  if (s === "null" || s === '""' || s === "''")
    return null;
  if (/^-?\d+(\.\d+)?$/.test(s))
    return Number(s);
  if (/^".*"$/.test(s) || /^'.*'$/.test(s))
    return unquote(s);
  return void 0;
}

// src/selection.ts
var LINE = /^([ \t]*)((?:[-*+]|\d+[.)])[ \t]+(?:\[[^\]]\][ \t]+)?|#{1,6}[ \t]+|>[ \t]+)?(.*)$/;
var CHECKBOX = /(\[[^\]]\][ \t]+)$/;
var ILLEGAL = /[\\/:*?"<>|#^[\]]/g;
var MAX_TITLE = 100;
function parseSelection(text) {
  var _a;
  const empty = { title: "", body: "", prefix: "" };
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && lines[lines.length - 1].trim() === "")
    lines.pop();
  let first = 0;
  while (first < lines.length && lines[first].trim() === "")
    first++;
  if (first >= lines.length)
    return { ...empty, error: "Nothing to convert \u2014 the selection is empty." };
  const lead = "\n".repeat(first);
  const m = LINE.exec(lines[first]);
  const indent = m ? m[1] : "";
  const marker = m ? (_a = m[2]) != null ? _a : "" : "";
  const rest = m ? m[3] : lines[first];
  const title = sanitizeTitle(rest);
  if (!title)
    return { ...empty, error: `Cannot make a note name out of "${rest.trim()}".` };
  const prefix = lead + indent + marker.replace(CHECKBOX, "");
  return { title, body: dedent(lines.slice(first + 1)), prefix };
}
function sanitizeTitle(raw) {
  var _a;
  let s = raw.trim();
  const link = /^!?\[\[([^\]]+)\]\]$/.exec(s);
  if (link) {
    const parts = link[1].split("|");
    s = ((_a = parts[1]) != null ? _a : parts[0]).trim();
  }
  let previous;
  do {
    previous = s;
    s = s.replace(/^(\*\*|==|__|\*|_|`)(.+)\1$/, "$2").trim();
  } while (s !== previous);
  s = s.replace(ILLEGAL, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^\.+/, "").replace(/[.\s]+$/, "").trim();
  if (s.length > MAX_TITLE)
    s = s.slice(0, MAX_TITLE).trim();
  return s;
}
function dedent(lines) {
  const filled = lines.filter((l) => l.trim() !== "");
  if (filled.length === 0)
    return "";
  let common = Infinity;
  for (const line of filled) {
    const ws = /^[ \t]*/.exec(line)[0];
    if (ws.length < common)
      common = ws.length;
  }
  if (!isFinite(common) || common === 0)
    return lines.join("\n");
  return lines.map((l) => l.trim() === "" ? "" : l.slice(common)).join("\n");
}

// src/entry.ts
function buildEntry(props, tags, body) {
  const front = formatFrontmatter(props, tags);
  const text = body.trim() ? body.replace(/\s+$/, "") + "\n" : "";
  if (!front)
    return text;
  return front + (text ? "\n" + text : "");
}
function formatFrontmatter(props, tags) {
  const lines = [];
  const extra = tags.filter((t) => t.trim() !== "");
  for (const prop of props) {
    if (prop.key === "tags" && Array.isArray(prop.value)) {
      for (const t of prop.value)
        if (!extra.includes(t))
          extra.push(t);
      continue;
    }
    lines.push(...entryLines(prop.key, prop.value));
  }
  if (extra.length)
    lines.push(...entryLines("tags", extra));
  if (lines.length === 0)
    return "";
  return "---\n" + lines.join("\n") + "\n---\n";
}
function entryLines(key, value2) {
  const k = formatKey(key);
  if (Array.isArray(value2)) {
    if (value2.length === 0)
      return [`${k}:`];
    return [`${k}:`, ...value2.map((v) => `  - ${formatScalar(v)}`)];
  }
  if (value2 === null)
    return [`${k}:`];
  return [`${k}: ${formatScalar(value2)}`];
}
function formatKey(key) {
  return /^[A-Za-z0-9_][A-Za-z0-9 _.\-/]*$/.test(key) ? key : JSON.stringify(key);
}
var NEEDS_QUOTES = /^$|^[\s>|*&!%@`'"#[{,-]|[:#]\s|\s$|^(true|false|null|yes|no|on|off|~)$|^-?\d+(\.\d+)?$/i;
function formatScalar(value2) {
  if (typeof value2 !== "string")
    return String(value2);
  return NEEDS_QUOTES.test(value2) ? JSON.stringify(value2) : value2;
}

// test/obsidian-stub.ts
function normalizePath(path) {
  return path.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

// src/basefiles.ts
function listBaseFiles(app) {
  return app.vault.getFiles().filter((f) => f.extension === "base").sort((a, b) => a.path.localeCompare(b.path));
}
function resolveBaseLink(app, input, sourcePath = "") {
  let text = input.trim();
  if (!text)
    return { file: null, view: null };
  const url = /^obsidian:\/\/[^\s]*[?&]file=([^&\s]+)/i.exec(text);
  if (url) {
    try {
      text = decodeURIComponent(url[1]);
    } catch (e) {
      text = url[1];
    }
  }
  const link = /^!?\[\[([^\]]+)\]\]$/.exec(text);
  if (link)
    text = link[1];
  const pipe = text.indexOf("|");
  if (pipe !== -1)
    text = text.slice(0, pipe);
  let view = null;
  const hash = text.indexOf("#");
  if (hash !== -1) {
    view = text.slice(hash + 1).trim() || null;
    text = text.slice(0, hash);
  }
  text = text.trim().replace(/^\/+/, "");
  if (!text)
    return { file: null, view };
  return { file: findBase(app, text, sourcePath), view };
}
function findBase(app, name, sourcePath) {
  var _a;
  const candidates = name.toLowerCase().endsWith(".base") ? [name] : [name + ".base", name];
  for (const candidate of candidates) {
    const direct = app.vault.getFileByPath(normalizePath(candidate));
    if (direct && direct.extension === "base")
      return direct;
    const linked = app.metadataCache.getFirstLinkpathDest(candidate, sourcePath);
    if (linked && linked.extension === "base")
      return linked;
  }
  const wanted = name.toLowerCase().replace(/\.base$/, "");
  const files = listBaseFiles(app);
  return (_a = files.find((f) => f.basename.toLowerCase() === wanted)) != null ? _a : null;
}

// src/create.ts
function selectedLines(editor) {
  const a = editor.getCursor("from");
  const b = editor.getCursor("to");
  let last = b.line;
  if (last > a.line && b.ch === 0)
    last--;
  const from = { line: a.line, ch: 0 };
  const to = { line: last, ch: editor.getLine(last).length };
  return { text: editor.getRange(from, to), from, to };
}
function targetFolder(spec, base, settings) {
  var _a, _b;
  if (spec.folder !== null)
    return trimFolder(spec.folder);
  const fallback = trimFolder(settings.fallbackFolder);
  if (fallback)
    return fallback;
  return trimFolder((_b = (_a = base.parent) == null ? void 0 : _a.path) != null ? _b : "");
}
function trimFolder(folder) {
  const trimmed = folder.trim().replace(/^\/+|\/+$/g, "");
  return trimmed === "." ? "" : trimmed;
}
async function createEntry(app, editor, req, settings) {
  await ensureFolder(app, req.folder);
  const path = uniquePath(app, req.folder, req.parts.title);
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
  const file = await app.vault.create(path, buildEntry(req.props, req.tags, req.parts.body));
  rewriteSource(editor, req, name, settings.sourceAction);
  return file;
}
function rewriteSource(editor, req, name, action) {
  if (action === "leave")
    return;
  const { from, to } = req.selection;
  if (action === "remove") {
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
function uniquePath(app, folder, title) {
  const stem = folder ? `${folder}/${title}` : title;
  let path = normalizePath(`${stem}.md`);
  for (let n = 2; app.vault.getAbstractFileByPath(path); n++) {
    path = normalizePath(`${stem} ${n}.md`);
  }
  return path;
}
async function ensureFolder(app, folder) {
  if (!folder)
    return;
  let path = "";
  for (const part of normalizePath(folder).split("/").filter(Boolean)) {
    path = path ? `${path}/${part}` : part;
    if (app.vault.getAbstractFileByPath(path))
      continue;
    try {
      await app.vault.createFolder(path);
    } catch (e) {
    }
  }
}

// src/types.ts
var DEFAULT_SETTINGS = {
  lastBasePath: "",
  lastViews: {},
  sourceAction: "link",
  openAfterCreate: false,
  fallbackFolder: ""
};

// test/fakes.ts
var FakeEditor = class {
  constructor(text, from, to) {
    this.cursor = { line: 0, ch: 0 };
    this.lines = text.split("\n");
    this.from = from;
    this.to = to;
  }
  getCursor(which) {
    return which === "from" ? this.from : this.to;
  }
  getLine(line) {
    var _a;
    return (_a = this.lines[line]) != null ? _a : "";
  }
  lastLine() {
    return this.lines.length - 1;
  }
  getRange(from, to) {
    const text = this.lines.join("\n");
    return text.slice(this.offset(from), this.offset(to));
  }
  replaceRange(replacement, from, to) {
    const text = this.lines.join("\n");
    const next = text.slice(0, this.offset(from)) + replacement + text.slice(this.offset(to));
    this.lines = next.split("\n");
  }
  setCursor(pos) {
    this.cursor = pos;
  }
  text() {
    return this.lines.join("\n");
  }
  offset(pos) {
    let n = 0;
    for (let i = 0; i < pos.line; i++)
      n += this.lines[i].length + 1;
    return n + pos.ch;
  }
};
var FakeVault = class {
  constructor() {
    this.files = /* @__PURE__ */ new Map();
    this.folders = /* @__PURE__ */ new Set();
    this.baseFiles = [];
  }
  /** Registers a .base file so it can be listed and resolved. */
  addBase(path) {
    const slash = path.lastIndexOf("/");
    const file = {
      path,
      basename: path.slice(slash + 1).replace(/\.base$/, ""),
      extension: "base",
      parent: { path: slash === -1 ? "/" : path.slice(0, slash) }
    };
    this.baseFiles.push(file);
    return file;
  }
  getFiles() {
    return [...this.baseFiles];
  }
  getAbstractFileByPath(path) {
    return this.files.has(path) || this.folders.has(path) ? { path } : null;
  }
  getFileByPath(path) {
    const base = this.baseFiles.find((f) => f.path === path);
    if (base)
      return base;
    return this.files.has(path) ? { path } : null;
  }
  async createFolder(path) {
    if (this.folders.has(path))
      throw new Error("Folder already exists.");
    this.folders.add(path);
    return { path };
  }
  async create(path, data) {
    if (this.files.has(path))
      throw new Error("File already exists.");
    this.files.set(path, data);
    const slash = path.lastIndexOf("/");
    return { path, basename: path.slice(slash + 1).replace(/\.md$/, "") };
  }
};
function fakeApp(vault) {
  return {
    vault,
    metadataCache: {
      // Roughly what Obsidian does: match on path, or on file name with or without
      // its extension.
      getFirstLinkpathDest(linkpath) {
        var _a;
        const wanted = linkpath.toLowerCase();
        return (_a = vault.baseFiles.find(
          (f) => f.path.toLowerCase() === wanted || `${f.basename}.${f.extension}`.toLowerCase() === wanted || f.basename.toLowerCase() === wanted
        )) != null ? _a : null;
      }
    }
  };
}

// test/harness.ts
var passed = 0;
var failed = 0;
function check(name, cond, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? "  \u2014 " + detail : ""}`);
  }
}
function value(props, key) {
  const hit = props.find((p) => p.key === key);
  return hit ? hit.value : "<missing>";
}
var TODO = {
  filters: { and: ['file.inFolder("Efforts/Backlog")'] },
  views: [
    { type: "table", name: "Daily", filters: { and: ["Done != true"] } },
    { type: "table", name: "TableAll" },
    { type: "list", name: "View" }
  ]
};
var CLIPS = {
  views: [{ type: "table", name: "Table", filters: { and: ['file.hasTag("clippings")'] } }]
};
var GROCERIES = {
  filters: { and: ['file.inFolder("Atlas/FoodGrocery/Grocery")'] },
  views: [
    { type: "table", name: "Groceries_All" },
    { type: "table", name: "Shopping", filters: { and: ["AddToList == true", "Shop != true"] } }
  ]
};
var BOOKS = {
  filters: { and: ['file.inFolder("Atlas/Books")'] },
  views: [
    { type: "cards", name: "Read" },
    { type: "cards", name: "ToRead", filters: { and: ['note["Read Date"].isEmpty()'] } }
  ]
};
{
  const spec = readBaseSpec(TODO);
  check("three views read", spec.views.length === 3, String(spec.views.length));
  check("first view is Daily/table", spec.views[0].name === "Daily" && spec.views[0].type === "table");
  check("no errors on a valid base", spec.errors.length === 0, spec.errors.join("; "));
  const broken = readBaseSpec({ filters: { and: [] } });
  check("a base without views reports an error", broken.errors.length === 1, broken.errors.join("; "));
  check("non-object input reports an error", readBaseSpec(null).errors.length === 1);
}
{
  const daily = deriveEntry(TODO, "Daily");
  check("folder comes from file.inFolder", daily.folder === "Efforts/Backlog", String(daily.folder));
  check("Done != true \u2192 Done: false", value(daily.props, "Done") === false, JSON.stringify(daily.props));
  check("nothing unsupported in Todo/Daily", daily.unsupported.length === 0, daily.unsupported.join("; "));
  const all = deriveEntry(TODO, "TableAll");
  check("a view without filters derives no props", all.props.length === 0, JSON.stringify(all.props));
  check("but still gets the base folder", all.folder === "Efforts/Backlog");
  const none = deriveEntry(TODO, null);
  check("no view selected \u2192 base filters only", none.props.length === 0 && none.folder === "Efforts/Backlog");
}
{
  const clips = deriveEntry(CLIPS, "Table");
  check("hasTag \u2192 tag", clips.tags.length === 1 && clips.tags[0] === "clippings", clips.tags.join(","));
  check("no folder filter \u2192 null folder", clips.folder === null, String(clips.folder));
  const shopping = deriveEntry(GROCERIES, "Shopping");
  check("AddToList == true \u2192 true", value(shopping.props, "AddToList") === true);
  check("Shop != true \u2192 false", value(shopping.props, "Shop") === false);
  check("props keep filter order", shopping.props.map((p) => p.key).join(",") === "AddToList,Shop");
  const toread = deriveEntry(BOOKS, "ToRead");
  check('note["Read Date"].isEmpty() \u2192 empty key', value(toread.props, "Read Date") === null, JSON.stringify(toread.props));
}
{
  const spec = deriveEntry(
    {
      filters: {
        and: [
          "note.Prio == 1",
          'note["Read Date"] == "2026-01-01"',
          "Rating == 4.5",
          'Status != "done"',
          "Flag != false"
        ]
      }
    },
    null
  );
  check("note.X reference", value(spec.props, "Prio") === 1);
  check('note["X"] reference', value(spec.props, "Read Date") === "2026-01-01");
  check("float literal", value(spec.props, "Rating") === 4.5);
  check("!= on a string is satisfied by absence", value(spec.props, "Status") === "<missing>");
  check("Flag != false \u2192 true", value(spec.props, "Flag") === true);
}
{
  const spec = deriveEntry(
    {
      filters: {
        and: [
          'file.inFolder("Inbox")',
          "Prio > 2",
          "Topics.isNotEmpty()",
          'file.name == "x"',
          { or: ['file.hasTag("a")', 'file.hasTag("b")'] }
        ]
      }
    },
    null
  );
  check("folder still found alongside odd filters", spec.folder === "Inbox");
  check("no properties invented", spec.props.length === 0, JSON.stringify(spec.props));
  check("four statements reported", spec.unsupported.length === 4, spec.unsupported.join(" | "));
  check("or branch is described", spec.unsupported.some((u) => u.startsWith("or(")), spec.unsupported.join(" | "));
  check("file.name is not treated as a property", spec.unsupported.some((u) => u.includes("file.name")));
}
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
{
  check("illegal characters removed", parseSelection("- Meet: Bob/Alice?").title === "Meet Bob Alice");
  check("wikilink unwrapped", parseSelection("- [[Existing note]]").title === "Existing note");
  check("wikilink alias wins", parseSelection("- [[note|Nice name]]").title === "Nice name");
  check("bold stripped", parseSelection("- **Urgent thing**").title === "Urgent thing");
  check("blank selection errors", parseSelection("\n\n").error !== void 0);
  check("marker-only selection errors", parseSelection("- ").error !== void 0);
  check("leading blank lines kept in the prefix", parseSelection("\n- Thing").prefix === "\n- ");
  check("long titles are cut", parseSelection("x".repeat(200)).title.length === 100);
}
{
  const props = [
    { key: "Done", value: false, from: "Done != true" },
    { key: "Read Date", value: null, from: "isEmpty" },
    { key: "Prio", value: 1, from: "Prio == 1" },
    { key: "Status", value: "in progress", from: 'Status == "in progress"' }
  ];
  const front = formatFrontmatter(props, ["clippings"]);
  check(
    "frontmatter shape",
    front === "---\nDone: false\nRead Date:\nPrio: 1\nStatus: in progress\ntags:\n  - clippings\n---\n",
    JSON.stringify(front)
  );
  check("no props, no frontmatter", formatFrontmatter([], []) === "");
  check(
    "strings that YAML would misread are quoted",
    formatFrontmatter([{ key: "N", value: "true", from: "" }], []) === '---\nN: "true"\n---\n',
    formatFrontmatter([{ key: "N", value: "true", from: "" }], [])
  );
  check(
    "ISO dates stay dates",
    formatFrontmatter([{ key: "Deadline", value: "2026-01-01", from: "" }], []) === "---\nDeadline: 2026-01-01\n---\n"
  );
  const note2 = buildEntry([{ key: "Done", value: false, from: "" }], [], "- order boards\n");
  check("body follows a blank line", note2 === "---\nDone: false\n---\n\n- order boards\n", JSON.stringify(note2));
  check("no frontmatter and no body \u2192 empty note", buildEntry([], [], "  \n") === "");
  check("body only", buildEntry([], [], "text") === "text\n");
}
{
  const vault = new FakeVault();
  vault.addBase("Efforts/Todo.base");
  vault.addBase("Clips.base");
  const app = fakeApp(vault);
  const resolve = (input) => {
    const link = resolveBaseLink(app, input);
    return { path: link.file ? link.file.path : null, view: link.view };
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
async function editorChecks() {
  const settings = { ...DEFAULT_SETTINGS };
  const doc = "# Notes\n\n  - Fix the deck\n    - order boards\n    - rent saw\n\ntail\n";
  {
    const editor = new FakeEditor(doc, { line: 2, ch: 6 }, { line: 2, ch: 6 });
    const sel = selectedLines(editor);
    check("cursor line is taken whole", sel.text === "  - Fix the deck", JSON.stringify(sel.text));
    check("range starts at column 0", sel.from.ch === 0 && sel.to.ch === 16);
  }
  {
    const editor = new FakeEditor(doc, { line: 2, ch: 0 }, { line: 5, ch: 0 });
    const sel = selectedLines(editor);
    check("trailing line-start is not counted as a line", sel.to.line === 4, String(sel.to.line));
    check(
      "three lines selected",
      sel.text === "  - Fix the deck\n    - order boards\n    - rent saw",
      JSON.stringify(sel.text)
    );
  }
  {
    const vault = new FakeVault();
    const editor = new FakeEditor(doc, { line: 2, ch: 0 }, { line: 4, ch: 14 });
    const selection = selectedLines(editor);
    const parts = parseSelection(selection.text);
    const spec = deriveEntry(TODO, "Daily");
    const file = await createEntry(
      fakeApp(vault),
      editor,
      { folder: spec.folder, props: spec.props, tags: spec.tags, parts, selection },
      settings
    );
    check("note lands in the base folder", file.path === "Efforts/Backlog/Fix the deck.md", file.path);
    check(
      "note content",
      vault.files.get(file.path) === "---\nDone: false\n---\n\n- order boards\n- rent saw\n",
      JSON.stringify(vault.files.get(file.path))
    );
    check(
      "source lines collapse to a link, indent kept",
      editor.text() === "# Notes\n\n  - [[Fix the deck]]\n\ntail\n",
      JSON.stringify(editor.text())
    );
    check("folders created as needed", vault.folders.has("Efforts") && vault.folders.has("Efforts/Backlog"));
    check("cursor left after the link", editor.cursor.line === 2 && editor.cursor.ch === 20, JSON.stringify(editor.cursor));
  }
  {
    const vault = new FakeVault();
    vault.files.set("Inbox/Fix the deck.md", "older");
    vault.files.set("Inbox/Fix the deck 2.md", "older still");
    const editor = new FakeEditor("- Fix the deck\n", { line: 0, ch: 0 }, { line: 0, ch: 0 });
    const selection = selectedLines(editor);
    const parts = parseSelection(selection.text);
    const file = await createEntry(
      fakeApp(vault),
      editor,
      { folder: "Inbox", props: [], tags: [], parts, selection },
      settings
    );
    check("collision suffix", file.path === "Inbox/Fix the deck 3.md", file.path);
    check("link points at the note actually created", editor.text().startsWith("- [[Fix the deck 3]]"), editor.text());
  }
  {
    const vault = new FakeVault();
    const editor = new FakeEditor("a\n- Fix the deck\nb\n", { line: 1, ch: 0 }, { line: 1, ch: 0 });
    const selection = selectedLines(editor);
    const parts = parseSelection(selection.text);
    await createEntry(
      fakeApp(vault),
      editor,
      { folder: "", props: [], tags: [], parts, selection },
      { ...settings, sourceAction: "remove" }
    );
    check("remove takes the line break too", editor.text() === "a\nb\n", JSON.stringify(editor.text()));
    check("root folder note", vault.files.has("Fix the deck.md"), [...vault.files.keys()].join(","));
  }
  {
    const vault = new FakeVault();
    const editor = new FakeEditor("- Fix the deck\n", { line: 0, ch: 0 }, { line: 0, ch: 0 });
    const selection = selectedLines(editor);
    const parts = parseSelection(selection.text);
    await createEntry(
      fakeApp(vault),
      editor,
      { folder: "", props: [], tags: [], parts, selection },
      { ...settings, sourceAction: "leave" }
    );
    check("leave keeps the source untouched", editor.text() === "- Fix the deck\n", JSON.stringify(editor.text()));
  }
  {
    const clips = deriveEntry(CLIPS, "Table");
    const base = { path: "Clips.base", parent: { path: "/" } };
    check("falls back to the base's own folder", targetFolder(clips, base, settings) === "");
    check(
      "the setting wins when set",
      targetFolder(clips, base, { ...settings, fallbackFolder: "/Inbox/" }) === "Inbox",
      targetFolder(clips, base, { ...settings, fallbackFolder: "/Inbox/" })
    );
    const nested = { path: "Atlas/Books.base", parent: { path: "Atlas" } };
    check("otherwise next to the .base file", targetFolder(clips, nested, settings) === "Atlas");
  }
}
void editorChecks().then(() => {
  console.log(`
${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
});
