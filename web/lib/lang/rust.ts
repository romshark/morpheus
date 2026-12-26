import { tags as t } from "@lezer/highlight";
import { parser } from "@lezer/rust";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("rust", {
	...lezerLanguage(parser, [
		{ tag: t.macroName, class: "function" },
		{ tag: t.meta, class: "attribute" },
		// Lifetimes.
		{ tag: t.special(t.variableName), class: "type" },
	]),
	// A lifetime's ' has no closing one.
	quotes: '"',
});
