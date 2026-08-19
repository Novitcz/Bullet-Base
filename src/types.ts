// Shared types. Nothing in here may import "obsidian" — this module is part of
// the headless core exercised by test/harness.ts.

/** A frontmatter value we know how to derive from a base filter. */
export type PropValue = string | number | boolean | null | string[];

export interface DerivedProp {
	key: string;
	value: PropValue;
	/** The filter statement this came from, shown in the modal preview. */
	from: string;
}

export interface BaseView {
	name: string;
	type: string;
}

/** What we could read out of a .base file. */
export interface BaseSpec {
	views: BaseView[];
	errors: string[];
}

/** Everything needed to write a note that lands in a given base view. */
export interface EntrySpec {
	/** Target folder from `file.inFolder(...)`, or null when the base has none. */
	folder: string | null;
	props: DerivedProp[];
	tags: string[];
	/** Filter statements we could not satisfy automatically. */
	unsupported: string[];
}

/** What to do with the lines the entry was made from. */
export type SourceAction = "link" | "leave" | "remove";

export interface BulletBaseSettings {
	/** Vault path of the last base used, prefilled into the prompt. */
	lastBasePath: string;
	/** Last view picked, per base path. */
	lastViews: Record<string, string>;
	sourceAction: SourceAction;
	openAfterCreate: boolean;
	/** Where entries go when the base has no folder filter. Empty = next to the .base file. */
	fallbackFolder: string;
}

export const DEFAULT_SETTINGS: BulletBaseSettings = {
	lastBasePath: "",
	lastViews: {},
	sourceAction: "link",
	openAfterCreate: false,
	fallbackFolder: "",
};
