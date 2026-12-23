import type { CodeToken, CodeTokenType } from "../code-language";
import { register } from "./register";

const sticky = (src: string) => new RegExp(src, "y");

// An argument header: "{" and a name, then "," or "}".
const HEADER = sticky("\\{\\s*[A-Za-z_]\\w*\\s*(?:,|\\})");
// WORDS types the keywords of an argument, tried in order.
const WORDS: [RegExp, CodeTokenType][] = [
	[sticky("(?:plural|select|selectordinal|offset|number|date|time)\\b"), "keyword"],
	[sticky("(?:=\\d+|zero|one|two|few|many|other)\\b"), "constant"],
	[sticky("(?:integer|currency|percent|scientific|short|medium|long|full)\\b"), "keyword"],
];
const NUMBER = sticky("\\d+");
const NAME = sticky("[A-Za-z_]\\w*");
const SPACE = sticky("\\s*");

// tokenize types argument names, argument types, selectors, styles, # and
// numbers inside braces, apostrophe-quoted text and braces. Message text
// outside braces stays plain.
function tokenize(text: string): CodeToken[] {
	const out: CodeToken[] = [];
	// headers holds the brace depth of each open argument. headerName is the
	// depth whose argument name is still to come, 0 for none.
	const headers: number[] = [];
	let headerName = 0;
	let depth = 0;
	let pos = 0;
	const at = (re: RegExp) => {
		re.lastIndex = pos;
		return re.exec(text)?.[0].length ?? 0;
	};
	const emit = (len: number, type: CodeTokenType | null) => {
		if (type) out.push({ start: pos, end: pos + len, type });
		pos += len;
	};
	while (pos < text.length) {
		const ch = text[pos];
		if (ch === "'") {
			if (text[pos + 1] === "'") emit(2, "string");
			else {
				const close = text.indexOf("'", pos + 1);
				emit((close < 0 ? text.length : close + 1) - pos, "string");
			}
			continue;
		}
		if (/\s/.test(ch)) {
			pos++;
			continue;
		}
		if (ch === "{") {
			depth++;
			if (at(HEADER)) {
				headers.push(depth);
				headerName = depth;
			}
			emit(1, "bracket");
			continue;
		}
		if (ch === "}") {
			if (headers.at(-1) === depth) {
				headers.pop();
				if (headerName === depth) headerName = 0;
			}
			depth--;
			emit(1, "bracket");
			continue;
		}
		if (depth > 0 && depth === headers.at(-1)) {
			const name = at(NAME);
			if (headerName === depth && name) {
				headerName = 0;
				emit(name, "variable");
				continue;
			}
			if (ch === ",") {
				emit(1, "punctuation");
				continue;
			}
			const word = WORDS.find(([re]) => at(re));
			if (word) emit(at(word[0]), word[1]);
			else if (name) {
				// A word before "{" is a select case.
				SPACE.lastIndex = pos + name;
				SPACE.exec(text);
				emit(name, text[SPACE.lastIndex] === "{" ? "constant" : null);
			} else pos++;
			continue;
		}
		const number = depth > 0 ? at(NUMBER) : 0;
		if (depth > 0 && ch === "#") emit(1, "constant");
		else if (number) emit(number, "number");
		else pos++;
	}
	return out;
}

register("icu", { tokenize });
