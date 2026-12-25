import type { CodeToken, CodeTokenType } from "../code-language";
import { register } from "./register";

// Capture group i of RE is token type TYPES[i-1]. A string before a colon is a key.
const RE =
	/("(?:[^"\\\n]|\\.)*")(?=\s*:)|("(?:[^"\\\n]|\\.)*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\]])|([,:])/g;
const TYPES: CodeTokenType[] = ["property", "string", "number", "constant", "bracket", "punctuation"];

function tokenize(text: string): CodeToken[] {
	const out: CodeToken[] = [];
	for (const m of text.matchAll(RE)) {
		const group = m.findIndex((g, i) => i > 0 && g !== undefined);
		out.push({ start: m.index, end: m.index + m[0].length, type: TYPES[group - 1] });
	}
	return out;
}

register("json", { tokenize });
