import type { CodeToken, CodeTokenType } from "../code-language";
import { register } from "./register";

// LINE matches a comment, or an assignment up to its value.
const LINE = /^[ \t]*(?:(#.*)|(?:(export)[ \t]+)?([\w.-]+)[ \t]*(=)[ \t]*)/dgm;
const LINE_TYPES: CodeTokenType[] = ["comment", "keyword", "property", "operator"];
// The backslash alternative keeps an escaped $ in the string.
const VARIABLE = /\\.|(\$\{[^}\n]*\}|\$[A-Za-z_]\w*)/g;

function tokenize(text: string): CodeToken[] {
	const out: CodeToken[] = [];
	// value emits a string, split around the variables in it.
	const value = (start: number, end: number) => {
		let from = start;
		for (const m of text.slice(start, end).matchAll(VARIABLE)) {
			if (!m[1]) continue;
			const at = start + m.index;
			if (at > from) out.push({ start: from, end: at, type: "string" });
			from = at + m[1].length;
			out.push({ start: at, end: from, type: "variable" });
		}
		if (end > from) out.push({ start: from, end, type: "string" });
	};
	LINE.lastIndex = 0;
	for (let m = LINE.exec(text); m; m = LINE.exec(text)) {
		LINE_TYPES.forEach((type, i) => {
			const span = m?.indices?.[i + 1];
			if (span) out.push({ start: span[0], end: span[1], type });
		});
		if (m[1]) continue;
		const pos = LINE.lastIndex;
		const eol = text.indexOf("\n", pos) < 0 ? text.length : text.indexOf("\n", pos);
		const quote = text[pos];
		let end = eol;
		if (quote === '"' || quote === "'" || quote === "`") {
			let i = pos + 1;
			while (i < text.length && text[i] !== quote) i += quote === '"' && text[i] === "\\" ? 2 : 1;
			// A quoted value may span lines. Without a closing quote it ends with
			// the line, which keeps the lines below colored while typing.
			if (i < text.length) end = i + 1;
			if (quote === '"') value(pos, end);
			else out.push({ start: pos, end, type: "string" });
		} else {
			const raw = text
				.slice(pos, eol)
				.replace(/(?:^|\s)#.*$/, "")
				.trimEnd();
			end = pos + raw.length;
			if (/^-?\d+(?:\.\d+)?$/.test(raw)) out.push({ start: pos, end, type: "number" });
			else if (/^(?:true|false)$/i.test(raw)) out.push({ start: pos, end, type: "constant" });
			else value(pos, end);
		}
		const comment = /^[ \t]*#.*/.exec(
			text.slice(end, text.indexOf("\n", end) < 0 ? undefined : text.indexOf("\n", end)),
		);
		if (comment) {
			const start = end + comment[0].indexOf("#");
			end += comment[0].length;
			out.push({ start, end, type: "comment" });
		}
		LINE.lastIndex = end;
	}
	return out;
}

register("dotenv", { tokenize });
