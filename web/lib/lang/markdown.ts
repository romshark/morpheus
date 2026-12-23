import { tags as t } from "@lezer/highlight";
import { GFM, parser } from "@lezer/markdown";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// Markdown's tags describe text, which the shared rules leave out. Headings,
// links and code take the nearest token types, and the markup the punctuation
// color. Emphasis gets none, because a highlight can't set font weight or
// style. Fenced code takes the code color as a whole.
register(
	"markdown",
	lezerLanguage(parser.configure(GFM), [
		{ tag: t.heading, class: "keyword" },
		{ tag: t.link, class: "property" },
		{ tag: t.url, class: "constant" },
		{ tag: t.monospace, class: "string" },
		{ tag: t.quote, class: "comment" },
		{ tag: t.character, class: "constant" },
		{ tag: [t.processingInstruction, t.contentSeparator], class: "punctuation" },
	]),
);
