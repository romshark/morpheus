import { type Parser, type SyntaxNodeRef, type Tree, TreeFragment } from "@lezer/common";
import { highlightTree, type Tag, tags as t, tagHighlighter } from "@lezer/highlight";
import type { CodeLanguage, CodeToken, CodeTokenType, LanguageLookup } from "../code-language";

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

// Nested is code in another language inside the text: the language's name and
// the ranges of its code, which join into 1 text.
export interface Nested {
	language: string;
	ranges: [number, number][];
}

// lezerLanguage tokenizes with a Lezer parser. rules add to the shared rules
// and win over them. nest finds code in another language at a node, such as a
// Markdown fence, and returns null elsewhere. That code takes the colors of the
// language its name looks up, if the page defines it.
export function lezerLanguage(
	parser: Parser,
	rules: TagRule[] = [],
	nest?: (node: SyntaxNodeRef, text: string) => Nested | null,
): CodeLanguage {
	const h = rules.length > 0 ? tagHighlighter([...RULES, ...rules]) : highlighter;
	// last holds the tokens of the nested code in the last text. An unchanged
	// block then costs no parse, however many the text holds.
	let last = new Map<string, CodeToken[]>();
	// nestedTokens returns the tokens of code, or null if its language throws.
	// Tokens made while a language they looked up was undefined go uncached,
	// because the repaint after its definition must not reuse them.
	const nestedTokens = (
		next: Map<string, CodeToken[]>,
		name: string,
		language: CodeLanguage,
		code: string,
		lookup: LanguageLookup,
	) => {
		const key = `${name}\0${code}`;
		let tokens = next.get(key) ?? last.get(key);
		if (!tokens) {
			let missed = false;
			try {
				tokens = [
					...language.tokenize(code, (n) => {
						const l = lookup(n);
						missed ||= !l;
						return l;
					}),
				];
			} catch (err) {
				console.error(`language "${name}" failed to tokenize`, err);
				return null;
			}
			if (missed) return tokens;
		}
		next.set(key, tokens);
		return tokens;
	};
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
		tokenize(text: string, lookup?: LanguageLookup): CodeToken[] {
			const tree = parse(text);
			const out: CodeToken[] = [];
			// classes lists the inherited classes first, the token's own last.
			highlightTree(tree, h, (start, end, classes) => {
				out.push({ start, end, type: classes.slice(classes.lastIndexOf(" ") + 1) as CodeTokenType });
			});
			if (!nest || !lookup) return out;
			// covered holds the ranges of nested code in text order, inner its tokens.
			const covered: [number, number][] = [];
			const inner: CodeToken[] = [];
			const next = new Map<string, CodeToken[]>();
			tree.iterate({
				enter: (node) => {
					const found = nest(node, text);
					if (!found) return;
					const { ranges } = found;
					const language = lookup(found.language);
					if (!language || ranges.length === 0) return false;
					const code = ranges.map(([from, to]) => text.slice(from, to)).join("");
					const tokens = nestedTokens(next, found.language, language, code, lookup);
					if (!tokens) return false;
					covered.push(...ranges);
					// starts[i] is where ranges[i] begins in code. A token across
					// 2 ranges splits in 2.
					const starts: number[] = [];
					let at = 0;
					for (const [from, to] of ranges) {
						starts.push(at);
						at += to - from;
					}
					// r is the range that holds the token's start.
					let r = 0;
					for (const tok of tokens) {
						if (!(tok.start >= 0 && tok.end > tok.start && tok.end <= code.length)) continue;
						while (r > 0 && starts[r] > tok.start) r--;
						while (r + 1 < ranges.length && starts[r + 1] <= tok.start) r++;
						for (let i = r; i < ranges.length && starts[i] < tok.end; i++) {
							const [from, to] = ranges[i];
							const shift = from - starts[i];
							const s = Math.max(tok.start + shift, from);
							const e = Math.min(tok.end + shift, to);
							if (s < e) inner.push({ start: s, end: e, type: tok.type });
						}
					}
					return false;
				},
			});
			last = next;
			if (covered.length === 0) return out;
			let c = 0;
			const kept = out.filter((tok) => {
				while (c < covered.length && covered[c][1] <= tok.start) c++;
				return !(c < covered.length && covered[c][0] <= tok.start && tok.end <= covered[c][1]);
			});
			return kept.concat(inner).sort((a, b) => a.start - b.start);
		},
	};
}
