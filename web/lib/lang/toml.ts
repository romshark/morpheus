import type { CodeToken, CodeTokenType } from "../code-language";
import { register } from "./register";

const sticky = (src: string) => new RegExp(src, "y");

const PART = `(?:[\\w-]+|"(?:[^"\\\\\\n]|\\\\.)*"|'[^'\\n]*')`;
// KEY matches 1 part of a dotted key that ends in "=".
const KEY = sticky(`${PART}(?=[ \\t]*(?:\\.[ \\t]*${PART}[ \\t]*)*=)`);
const NAME = sticky(PART);
const RULES: [RegExp, CodeTokenType][] = [
	[sticky("#.*"), "comment"],
	[sticky(`"(?:[^"\\\\\\n]|\\\\.)*"?|'[^'\\n]*'?`), "string"],
	[sticky("(?:true|false)\\b"), "constant"],
	// Dates and times come first, because each starts like an integer.
	[
		sticky(
			"(?:\\d{4}-\\d\\d-\\d\\d(?:[Tt ](?=\\d))?)?(?:\\d\\d:\\d\\d(?::\\d\\d(?:\\.\\d+)?)?(?:[Zz]|[+-]\\d\\d:\\d\\d)?)?",
		),
		"number",
	],
	[sticky("0x[\\da-fA-F_]+|0o[0-7_]+|0b[01_]+"), "number"],
	[sticky("[+-]?(?:(?:inf|nan)\\b|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d[\\d_]*)?)"), "number"],
	[sticky("[[\\]{}]"), "bracket"],
	[sticky("="), "operator"],
	[sticky("[.,]"), "punctuation"],
];
const WORD = sticky("[\\w-]+");

function tokenize(text: string): CodeToken[] {
	const out: CodeToken[] = [];
	let pos = 0;
	// depth counts open arrays and inline tables. A line that starts with "["
	// is a table header only outside of them.
	let depth = 0;
	let header = false;
	let lineStart = true;
	const at = (re: RegExp) => {
		re.lastIndex = pos;
		return re.exec(text)?.[0].length ?? 0;
	};
	const emit = (len: number, type: CodeTokenType) => {
		out.push({ start: pos, end: pos + len, type });
		pos += len;
	};
	while (pos < text.length) {
		const ch = text[pos];
		if (ch === "\n") {
			lineStart = true;
			header = false;
			pos++;
			continue;
		}
		if (/\s/.test(ch)) {
			pos++;
			continue;
		}
		if (lineStart && depth === 0 && ch === "[") header = true;
		lineStart = false;
		const triple = text.slice(pos, pos + 3);
		if (triple === '"""' || triple === "'''") {
			let i = pos + 3;
			while (i < text.length && !text.startsWith(triple, i)) i += ch === '"' && text[i] === "\\" ? 2 : 1;
			i += 3;
			// The string may end in 1 or 2 quotes of its own.
			for (let n = 0; n < 2 && text[i] === ch; n++) i++;
			emit(Math.min(i, text.length) - pos, "string");
			continue;
		}
		const name = at(header ? NAME : KEY);
		if (name) {
			emit(name, header ? "type" : "property");
			continue;
		}
		const rule = RULES.find(([re]) => at(re));
		if (!rule) {
			pos += at(WORD) || 1;
			continue;
		}
		if (!header) {
			if (ch === "[" || ch === "{") depth++;
			else if ((ch === "]" || ch === "}") && depth > 0) depth--;
		}
		emit(at(rule[0]), rule[1]);
	}
	return out;
}

register("toml", { tokenize });
