import { type Parser, type Tree, TreeFragment } from "@lezer/common";
import { highlightTree, type Tag, tags as t, tagHighlighter } from "@lezer/highlight";
import type { CodeLanguage, CodeToken, CodeTokenType } from "../code-language";

// TagRule gives the tags their token type.
export interface TagRule {
	tag: Tag | readonly Tag[];
	class: CodeTokenType;
}

// The build, or a page's import map, points every Lezer grammar's runtime
// imports at this module, which makes 1 copy of the runtime serve all Lezer
// languages on a page.
export * from "@lezer/common";
export * from "@lezer/highlight";
export * from "@lezer/lr";

// RULES map Lezer's highlight tags to token types. A tag without a rule takes
// the rule of its nearest parent tag, as tagName takes typeName's.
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

// RECENT is how many parses each language keeps to reparse from.
const RECENT = 4;

// lezerLanguage tokenizes with a Lezer parser. rules add to the shared rules
// and win over them.
export function lezerLanguage(parser: Parser, rules: TagRule[] = []): CodeLanguage {
	const h = rules.length > 0 ? tagHighlighter([...RULES, ...rules]) : highlighter;
	let recent: Parse[] = [];
	// parse reuses the parse of a recent text that shares the most with text,
	// which takes the difference as 1 edited region between a common prefix
	// and suffix. Parsing 20000 lines of JavaScript from scratch took 70 ms of
	// a keystroke in Chrome 159.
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
		// The new text replaces the one it was parsed from, which is usually its
		// own previous version.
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
