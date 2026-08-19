// Stands in for the "obsidian" module when the harness is bundled, so create.ts can be
// exercised headlessly. Only the runtime helpers it actually calls live here.

export function normalizePath(path: string): string {
	return path.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

/** Only reached if a test starts exercising readBase(), which would need real YAML. */
export function parseYaml(_yaml: string): unknown {
	throw new Error("parseYaml is not stubbed — tests feed baseparse.ts plain objects instead.");
}
