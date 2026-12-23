import type { CodeToken, CodeTokenType } from "../code-language";
import { parser as css } from "./css";
import { parser as go } from "./go";
import { parser as javascript } from "./javascript";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// A templ file (https://templ.guide) is Go with templ blocks of HTML. The
// tokenizer colors the HTML itself and leaves the Go to the Go grammar, the
// declarations and the expressions in the blocks alike. The grammar parses a
// copy of the text with the HTML blanked out, which keeps every offset. The
// build keeps ./css, ./go and ./javascript as imports of their modules, which
// load with this one and define their languages too.

const GO = lezerLanguage(go);
const JS = lezerLanguage(javascript);
const CSS = lezerLanguage(css);

const ID = /[A-Za-z_]/;
const WORD = /[A-Za-z_]\w*/y;
const TAG = /[A-Za-z][\w.:-]*/y;
const ATTR = /[^\s"'<>/={}?]+/y;
const EQ = /\s*\??=\s*/y;
const UNQUOTED = /[^\s>]+/y;
const ENTITY = /&(?:#\d+|#x[\da-fA-F]+|\w+);/y;
const CONTROL = /(?:if|else|for|switch)(?=[\s{])/y;
const CASE = /(?:case|default)\b/y;
const DECL = /(?:templ|css|script)(?=[ \t])/y;
// A text without a declaration at a line start is the inside of a templ
// block, as in a snippet.
const FILE = /^(?:package|import|templ|css|script|func|type|var|const)\b/m;
const SCRIPT_JS = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)?$/i;
const NONE = () => false;

function tokenize(text: string): CodeToken[] {
	const n = text.length;
	const out: CodeToken[] = [];
	// The text the Go grammar parses: spaces for the HTML, "func " for
	// "templ ", and a ";" after an expression that the HTML follows on its
	// line, where Go would want 1 between 2 statements.
	const sh = new Uint16Array(n);
	for (let i = 0; i < n; i++) sh[i] = text.charCodeAt(i);
	const semis: number[] = [];
	const funcs = new Set<number>();

	const tok = (start: number, end: number, type: CodeTokenType) => {
		if (end > start) out.push({ start, end, type });
	};
	const blank = (a: number, b: number) => {
		for (let i = a; i < b; i++) if (sh[i] !== 10) sh[i] = 32;
	};
	const at = (re: RegExp, i: number): string => {
		re.lastIndex = i;
		return re.exec(text)?.[0] ?? "";
	};
	const until = (s: string, i: number): number => {
		const e = text.indexOf(s, i);
		return e < 0 ? n : e + s.length;
	};
	const sub = (lang: typeof GO, a: number, b: number) => {
		for (const t of lang.tokenize(text.slice(a, b))) tok(a + t.start, a + t.end, t.type);
	};

	// goSkip returns the end of the Go string, rune or comment at i, else i.
	const goSkip = (i: number): number => {
		const c = text[i];
		if (c === "/" && text[i + 1] === "/") {
			const e = text.indexOf("\n", i);
			return e < 0 ? n : e;
		}
		if (c === "/" && text[i + 1] === "*") return until("*/", i + 2);
		if (c === "`") return until("`", i + 1);
		if (c !== '"' && c !== "'") return i;
		let j = i + 1;
		while (j < n && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
		return text[j] === c ? j + 1 : Math.min(j, n);
	};

	// ends reports whether Go ends the statement at the line break at i, as
	// after a name, a literal or a closing bracket, and not after an operator.
	const ends = (i: number): boolean => /[\w)\]}"'`]/.test(text.slice(0, i).trimEnd().at(-1) ?? "");

	// goScan returns the index of the first character from i where stop holds
	// outside brackets, strings and comments, or of an unmatched closing
	// bracket.
	const goScan = (i: number, stop: (c: string, i: number) => boolean): number => {
		let depth = 0;
		while (i < n) {
			const k = goSkip(i);
			if (k > i) {
				i = k;
				continue;
			}
			const c = text[i];
			if (depth === 0 && stop(c, i)) return i;
			if (c === "(" || c === "[" || c === "{") depth++;
			else if (c === ")" || c === "]" || c === "}") {
				if (depth === 0) return i;
				depth--;
			}
			i++;
		}
		return n;
	};

	const closeAt = (b: number): number => {
		const after = text[b] === "}" ? b + 1 : b;
		semis.push(after);
		return after;
	};

	// hole passes the Go expression in braces at i. An argument list as in
	// { attrs... } ends in "...", which Go allows only in a call.
	const hole = (i: number): number => {
		const e = goScan(i + 1, NONE);
		const inner = text.slice(i + 1, e).trimEnd();
		if (inner.endsWith("...")) blank(i + inner.length - 2, i + inner.length + 1);
		return closeAt(e);
	};

	// head returns the index of the "{" that opens the block of the if, else,
	// for or switch at i, else of the line's end. As gofmt writes Go, a space
	// precedes it, and none precedes the "{" of a composite literal, as in
	// range []string{"a"} {. A struct or interface type takes one either way.
	const head = (i: number): number => {
		const start = i;
		for (;;) {
			i = goScan(i, (c, k) => c === "{" || (c === "\n" && ends(k)));
			if (text[i] !== "{" || !/\s/.test(text[i - 1]) || /\b(?:struct|interface)\s*$/.test(text.slice(start, i))) {
				if (text[i] !== "{") return i;
				i = goScan(i + 1, NONE) + 1;
				continue;
			}
			return i;
		}
	};

	// control passes if, else, for or switch at i with the nodes in its braces.
	const control = (i: number, nodes: (i: number) => number): number => {
		const e = head(i);
		if (text[e] !== "{") return e;
		const b = nodes(e + 1);
		return text[b] === "}" ? b + 1 : b;
	};

	// call passes the component call at i, as in @Card(c) { children }.
	const call = (i: number): number => {
		tok(i, i + 1, "operator");
		blank(i, i + 1);
		let j = i + 1;
		for (;;) {
			j += at(WORD, j).length;
			while (text[j] === "(" || text[j] === "[") j = Math.min(goScan(j + 1, NONE) + 1, n);
			if (text[j] !== "." || !ID.test(text[j + 1] ?? "")) break;
			j++;
		}
		let k = j;
		while (text[k] === " " || text[k] === "\t") k++;
		if (text[k] !== "{") {
			semis.push(j);
			return j;
		}
		if (k > j) semis.push(k - 1);
		return closeAt(nodes(k + 1));
	};

	const attrs = (i: number, el: { type: string }): number => {
		while (i < n) {
			const c = text[i];
			if (c === ">" || c === "<" || c === "}" || text.startsWith("/>", i)) return i;
			if (/\s/.test(c)) {
				i++;
			} else if (c === "{") {
				i = hole(i);
			} else if (at(CONTROL, i)) {
				i = control(i, (j) => attrs(j, el));
			} else if (at(ATTR, i)) {
				const name = text.slice(i, ATTR.lastIndex);
				let j = i + name.length;
				tok(i, j, "attribute");
				const eq = at(EQ, j);
				if (!eq) {
					blank(i, j);
					i = j;
					continue;
				}
				const op = j + eq.indexOf(eq.trim());
				tok(op, op + eq.trim().length, "operator");
				blank(i, j + eq.length);
				j += eq.length;
				const q = text[j];
				if (q === "{") {
					i = hole(j);
					continue;
				}
				const v = q === '"' || q === "'" ? until(q, j + 1) : j + at(UNQUOTED, j).length;
				tok(j, v, "string");
				blank(j, v);
				if (name === "type") el.type = text.slice(j, v).replace(/^["']|["']$/g, "");
				i = v;
			} else {
				blank(i, i + 1);
				i++;
			}
		}
		return i;
	};

	const element = (i: number): number => {
		if (text[i + 1] === "!") {
			const e = until(">", i);
			blank(i, e);
			return e;
		}
		const closing = text[i + 1] === "/";
		const start = closing ? i + 2 : i + 1;
		const name = at(TAG, start);
		tok(i, start, "bracket");
		tok(start, start + name.length, "tag");
		blank(i, start + name.length);
		const el = { type: "" };
		let e = closing ? start + name.length : attrs(start + name.length, el);
		while (closing && /[ \t]/.test(text[e] ?? "")) e++;
		const end = text.startsWith("/>", e) ? e + 2 : text[e] === ">" ? e + 1 : e;
		tok(e, end, "bracket");
		blank(e, end);
		const raw = name.toLowerCase();
		if (closing || end === e || text[e] === "/" || (raw !== "script" && raw !== "style")) return end;
		// The content of <script> and <style> is JavaScript and CSS, which
		// html.js colors the same way.
		const re = new RegExp(`</${raw}`, "ig");
		re.lastIndex = end;
		const close = re.exec(text)?.index ?? n;
		if (raw === "script" ? SCRIPT_JS.test(el.type) : /^(?:text\/css)?$/i.test(el.type)) {
			sub(raw === "script" ? JS : CSS, end, close);
		}
		blank(end, close);
		return close;
	};

	const textRun = (i: number): number => {
		let j = i;
		for (; j < n; j++) {
			const c = text[j];
			if (c === "{" || c === "}" || c === "\n") break;
			if (c === "<" && /[A-Za-z/!]/.test(text[j + 1] ?? "")) break;
			if (c === "@" && j > i && /\s/.test(text[j - 1]) && ID.test(text[j + 1] ?? "")) break;
			if (c === "&" && at(ENTITY, j)) {
				const len = at(ENTITY, j).length;
				tok(j, j + len, "string");
				j += len - 1;
			}
		}
		j = Math.max(j, i + 1);
		blank(i, j);
		return j;
	};

	// nodes passes the nodes of a templ block from i, and returns the index of
	// the "}" that ends the block.
	const nodes = (i: number): number => {
		while (i < n) {
			const c = text[i];
			if (c === "}") return i;
			if (/\s/.test(c)) {
				i++;
			} else if (text.startsWith("<!--", i)) {
				const e = until("-->", i + 4);
				tok(i, e, "comment");
				blank(i, e);
				i = e;
			} else if (goSkip(i) > i && c === "/") {
				i = goSkip(i);
			} else if (text.startsWith("{{", i)) {
				const e = goScan(i + 2, NONE);
				i = text.startsWith("}}", e) ? e + 2 : e;
				semis.push(i);
			} else if (c === "{") {
				i = hole(i);
			} else if (c === "@" && ID.test(text[i + 1] ?? "")) {
				i = call(i);
			} else if (c === "<" && /[A-Za-z/!]/.test(text[i + 1] ?? "")) {
				i = element(i);
			} else if (at(CONTROL, i) && text[head(i)] === "{") {
				i = control(i, nodes);
			} else if (at(CASE, i) && text[goScan(i, (ch) => ch === ":" || ch === "\n")] === ":") {
				i = goScan(i, (ch) => ch === ":") + 1;
			} else {
				i = textRun(i);
			}
		}
		return n;
	};

	const declaration = (i: number, kw: string): number => {
		const head = goScan(i + kw.length, (c) => c === "{" || c === "\n");
		if (kw === "templ") {
			for (let k = 0; k < 5; k++) sh[i + k] = "func ".charCodeAt(k);
			funcs.add(i);
			tok(i, i + kw.length, "keyword");
			return text[head] === "{" ? closeAt(nodes(head + 1)) : head;
		}
		// The bodies of css and script blocks are no Go, and their headers
		// alone don't parse as Go.
		tok(i, i + kw.length, "keyword");
		let s = i + kw.length;
		while (text[s] === " " || text[s] === "\t") s++;
		tok(s, s + at(WORD, s).length, "function");
		const e = text[head] === "{" ? goScan(head + 1, NONE) : head;
		if (kw === "script" && e > head) sub(JS, head + 1, e);
		const end = text[e] === "}" ? e + 1 : e;
		blank(i, end);
		return end;
	};

	const file = FILE.test(text);
	if (file) {
		for (let i = 0; i < n; ) {
			const k = goSkip(i);
			const kw = k === i && (i === 0 || text[i - 1] === "\n") ? at(DECL, i) : "";
			i = kw ? declaration(i, kw) : Math.max(k, i + 1);
		}
	} else {
		for (let i = 0; i < n; i++) i = nodes(i);
	}

	const semi = new Set<number>();
	for (const p of semis) {
		if (sh[p] === 32 || sh[p] === 9) {
			sh[p] = 59;
			semi.add(p);
		}
	}
	// A block's inside parses as Go only in a function.
	const prefix = file ? "" : "func _() {\n";
	const shadow = prefix + new TextDecoder("utf-16le", { ignoreBOM: true }).decode(sh) + (file ? "" : "\n}");
	for (const t of GO.tokenize(shadow)) {
		const start = t.start - prefix.length;
		const end = t.end - prefix.length;
		if (start >= 0 && end <= n && !funcs.has(start) && !semi.has(start)) out.push({ start, end, type: t.type });
	}
	return out.sort((a, b) => a.start - b.start);
}

register("templ", { tokenize });
