import { parser as base, configureNesting } from "@lezer/html";
import { parser as css } from "./css";
import { parser as javascript } from "./javascript";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// The build keeps ./css and ./javascript as imports of css.js and
// javascript.js, which then define their languages too.
// A <script> of another type, such as application/json, stays plain text.
const nesting = configureNesting([
	{
		tag: "script",
		attrs: (a) => /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)?$/i.test(a.type ?? ""),
		parser: javascript,
	},
	{ tag: "style", attrs: (a) => /^(?:text\/css)?$/i.test(a.type ?? ""), parser: css },
]);

const parser = base.configure({ wrap: nesting });

register("html", lezerLanguage(parser));

// php.ts parses the text around PHP code with it.
export { parser };
