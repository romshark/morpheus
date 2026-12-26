import type { SyntaxNodeRef } from "@lezer/common";
import { tags as t } from "@lezer/highlight";
import { GFM, parser } from "@lezer/markdown";
import { lezerLanguage, type Nested } from "./lezer";
import { register } from "./register";

// ALIASES maps the short names common in info strings to the kit's names.
const ALIASES: Record<string, string> = {
	js: "javascript",
	ts: "typescript",
	yml: "yaml",
	md: "markdown",
	py: "python",
	rs: "rust",
	c: "cpp",
	"c++": "cpp",
	sh: "bash",
	shell: "bash",
	zsh: "bash",
	env: "dotenv",
};

// fence takes the language from the info string's first word. In a quote or a
// list, each line is its own CodeText, without the quote mark or indent.
const fence = (node: SyntaxNodeRef, text: string): Nested | null => {
	if (node.name !== "FencedCode") return null;
	const info = node.node.getChild("CodeInfo");
	const name = info && /^[^\s{]+/.exec(text.slice(info.from, info.to))?.[0].toLowerCase();
	if (!name) return null;
	return {
		language: ALIASES[name] ?? name,
		ranges: node.node.getChildren("CodeText").map((c): [number, number] => [c.from, c.to]),
	};
};

// The shared rules have no Markdown tags. These map them to the nearest token
// types. Emphasis gets none, because a highlight can't set font weight or style.
// Fenced code takes the colors of its language if the page defines it, and the
// string color otherwise.
register(
	"markdown",
	lezerLanguage(
		parser.configure(GFM),
		[
			{ tag: t.heading, class: "keyword" },
			{ tag: t.link, class: "property" },
			{ tag: t.url, class: "constant" },
			{ tag: t.monospace, class: "string" },
			{ tag: t.quote, class: "comment" },
			{ tag: t.character, class: "constant" },
			{ tag: [t.processingInstruction, t.contentSeparator], class: "punctuation" },
		],
		fence,
	),
);
