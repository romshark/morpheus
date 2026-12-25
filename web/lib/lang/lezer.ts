import { type Parser, type Tree, TreeFragment } from "@lezer/common";
import { highlightTree, type Tag, tags as t, tagHighlighter } from "@lezer/highlight";
import type { CodeLanguage, CodeToken, CodeTokenType } from "../code-language";

// TagRule maps Lezer tags to a token type.
export interface TagRule {
	tag: Tag | readonly Tag[];
	class: CodeTokenType;
}

// The build, or a page's import map, resolves every grammar's Lezer imports
// to this module, which leaves 1 copy of the runtime per page.
export * from "@lezer/common";
export * from "@lezer/highlight";
export * from "@lezer/lr";

const RULES: TagRule[] = [
	{ tag: t.comment, class: "comment" },
	{ tag: t.keyword, class: "keyword" },
	{ tag: [t.string, t.regexp], class: "string" },
	{ tag: [t.number, t.unit], class: "number" },
	{ tag: [t.bool, t.null, t.atom, t.self, t.escape, t.constant(t.name)], class: "constant" },
	{ tag: [t.variableName, t.labelName], class: "variable" },
	{ tag: [t.function(t.variableName), t.function(t.propertyName)], class: "function" },
	{ tag: [t.typeName, t.className, t.namespace], class: "type" },
	{ tag: t.propertyName, class: "property" },
	{ tag: t.tagName, class: "tag" },
	{ tag: t.attributeName, class: "attribute" },
	// function(punctuation) is the arrow of an arrow function.
	{ tag: [t.operator, t.function(t.punctuation)], class: "operator" },
	{ tag: [t.punctuation, t.derefOperator], class: "punctuation" },
	{ tag: t.bracket, class: "bracket" },
];

const highlighter = tagHighlighter(RULES);

interface Parse {
	text: string;
	tree: Tree;
}

// RECENT is how many parses each language keeps for incremental reparsing.
const RECENT = 4;

// lezerLanguage tokenizes with a Lezer parser. rules add to the shared rules
// and win over them.
export function lezerLanguage(parser: Parser, rules: TagRule[] = []): CodeLanguage {
	const h = rules.length > 0 ? tagHighlighter([...RULES, ...rules]) : highlighter;
	let recent: Parse[] = [];
	// parse reparses from the recent text with the longest common prefix plus
	// suffix, taking the rest as 1 edit. A full parse of 20000 lines of
	// JavaScript adds 70 ms to a keystroke in Chrome 159.
	const parse = (text: string): Tree => {
		let best: Parse | null = null;
		let shared = 0;
		let prefix = 0;
		let suffix = 0;
		for (const p of recent) {
			const old = p.text;
			const max = Math.min(old.length, text.length);
			let a = 0;
			while (a < max && old.charCodeAt(a) === text.charCodeAt(a)) a++;
			let b = 0;
			while (b < max - a && old.charCodeAt(old.length - 1 - b) === text.charCodeAt(text.length - 1 - b)) b++;
			if (a + b > shared || !best) {
				best = p;
				shared = a + b;
				prefix = a;
				suffix = b;
			}
		}
		if (best?.text === text) return best.tree;
		const fragments = best
			? TreeFragment.applyChanges(TreeFragment.addTree(best.tree), [
					{ fromA: prefix, toA: best.text.length - suffix, fromB: prefix, toB: text.length - suffix },
				])
			: undefined;
		const tree = parser.parse(text, fragments);
		// The new parse replaces its base when they share at least half the text.
		// The base is usually the same field's previous version.
		recent = [{ text, tree }, ...recent.filter((p) => p !== best || shared < text.length / 2)].slice(0, RECENT);
		return tree;
	};
	return {
		tokenize(text: string): CodeToken[] {
			const out: CodeToken[] = [];
			// classes lists the inherited classes first, the token's own last.
			highlightTree(parse(text), h, (start, end, classes) => {
				out.push({ start, end, type: classes.slice(classes.lastIndexOf(" ") + 1) as CodeTokenType });
			});
			return out;
		},
	};
}
