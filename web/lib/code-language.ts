// <neo-codearea> and <neo-textdiff> share 1 language registry and 1
// Highlight per token type. A language defined through either serves both.

export type CodeTokenType =
	| "comment"
	| "keyword"
	| "string"
	| "number"
	| "constant"
	| "variable"
	| "function"
	| "type"
	| "property"
	| "tag"
	| "attribute"
	| "operator"
	| "punctuation"
	| "bracket";

// CodeToken spans text[start:end], in UTF-16 code units.
export interface CodeToken {
	start: number;
	end: number;
	type: CodeTokenType;
}

// LanguageLookup returns the language defined as name, for code in another
// language inside the text, such as a Markdown fence.
export type LanguageLookup = (name: string) => CodeLanguage | undefined;

// CodeLanguage.tokenize must be a pure function of the whole text and the
// languages it looks up. The elements call it again on every change, and when
// a name it looked up gets defined.
export interface CodeLanguage {
	tokenize(text: string, lookup?: LanguageLookup): Iterable<CodeToken>;
	// The quotes <neo-codearea> closes as they are typed, "'` by default.
	quotes?: string;
}

const TOKEN_TYPES = new Set<string>([
	"comment",
	"keyword",
	"string",
	"number",
	"constant",
	"variable",
	"function",
	"type",
	"property",
	"tag",
	"attribute",
	"operator",
	"punctuation",
	"bracket",
]);

// The rules are spelled out because the bundle builder scans a module's
// source for the variables it reads and ships the sheet that sets them.
export const TOKEN_CSS = [
	"::highlight(neo-code-comment){color:var(--neo-code-comment)}",
	"::highlight(neo-code-keyword){color:var(--neo-code-keyword)}",
	"::highlight(neo-code-string){color:var(--neo-code-string)}",
	"::highlight(neo-code-number){color:var(--neo-code-number)}",
	"::highlight(neo-code-constant){color:var(--neo-code-constant)}",
	"::highlight(neo-code-variable){color:var(--neo-code-variable)}",
	"::highlight(neo-code-function){color:var(--neo-code-function)}",
	"::highlight(neo-code-type){color:var(--neo-code-type)}",
	"::highlight(neo-code-property){color:var(--neo-code-property)}",
	"::highlight(neo-code-tag){color:var(--neo-code-tag)}",
	"::highlight(neo-code-attribute){color:var(--neo-code-attribute)}",
	"::highlight(neo-code-operator){color:var(--neo-code-operator)}",
	"::highlight(neo-code-punctuation){color:var(--neo-code-punctuation)}",
	"::highlight(neo-code-bracket){color:var(--neo-code-bracket)}",
].join("");

const languages = new Map<string, CodeLanguage>();
// missing holds the names an element's language looked up before they were defined.
const users = new Map<Element, { repaint: () => void; missing: Set<string> }>();

// Without the API the elements still work, unhighlighted.
export const registry: HighlightRegistry | undefined = "highlights" in CSS ? CSS.highlights : undefined;
const highlights = new Map<string, Highlight>();

// highlight returns the Highlight named neo-code-<name>.
// Call it only when registry is set.
export function highlight(name: string): Highlight {
	let h = highlights.get(name);
	if (!h) {
		h = new Highlight();
		// An unmatched bracket's color beats the bracket token's.
		if (name === "unmatched") h.priority = 1;
		registry?.set(`neo-code-${name}`, h);
		highlights.set(name, h);
	}
	return h;
}

// Mark is 1 range of a highlight.
export type Mark = [Highlight, StaticRange];

export function showMarks(marks: Mark[], on: boolean): void {
	for (const [h, r] of marks) {
		if (on) h.add(r);
		else h.delete(r);
	}
}

// TextSeg is 1 node of an element's text, at text[start:end].
export interface TextSeg<N extends Node = Node> {
	node: N;
	start: number;
	end: number;
}

// segAt returns the index of the first seg that ends after i, or at i with
// atEnd, else segs.length. segs must be sorted and disjoint.
export function segAt(segs: TextSeg[], i: number, atEnd: boolean): number {
	let lo = 0;
	let hi = segs.length;
	while (lo < hi) {
		const m = (lo + hi) >> 1;
		const e = segs[m].end;
		if (atEnd ? e >= i : e > i) hi = m;
		else lo = m + 1;
	}
	return lo;
}

const warned = new Set<string>();

// warn warns once per message.
export function warn(tag: string, msg: string): void {
	const line = `<${tag}>: ${msg}`;
	if (warned.has(line)) return;
	warned.add(line);
	console.warn(line);
}

// defineLanguage registers language under name and repaints the elements that
// name it or looked it up.
export function defineLanguage(tag: string, name: string, language: CodeLanguage): void {
	if (typeof language?.tokenize !== "function") {
		console.error(`<${tag}>: language "${name}" has no tokenize function`);
		return;
	}
	if (languages.has(name)) {
		warn(tag, `language "${name}" is already defined`);
		return;
	}
	languages.set(name, language);
	for (const [el, user] of users) {
		if (user.missing.delete(name) || el.getAttribute("language") === name) user.repaint();
	}
}

export function languageNamed(name: string): CodeLanguage | undefined {
	return languages.get(name);
}

// watchLanguage calls repaint when el's language, or one it looked up, gets
// defined, until unwatchLanguage(el).
export function watchLanguage(el: Element, repaint: () => void): void {
	users.set(el, { repaint, missing: new Set() });
}

export function unwatchLanguage(el: Element): void {
	users.delete(el);
}

// checkLanguage warns if name is still undefined at the load event, because a language
// script may load after the bundle. definer is the class the warning points to.
export function checkLanguage(tag: string, definer: string, name: string | null): void {
	if (!name || languages.has(name)) return;
	const check = () => {
		if (!languages.has(name)) warn(tag, `language "${name}" is not defined (${definer}.defineLanguage)`);
	};
	if (document.readyState === "complete") setTimeout(check);
	else window.addEventListener("load", check, { once: true });
}

// codeTokens returns the valid tokens of el's text. It warns about invalid ones
// and returns none if tokenize throws.
export function codeTokens(
	tag: string,
	el: Element,
	name: string,
	language: CodeLanguage | undefined,
	text: string,
): CodeToken[] {
	const out: CodeToken[] = [];
	if (!language) return out;
	const missing = users.get(el)?.missing;
	const lookup: LanguageLookup = (n) => {
		const l = languages.get(n);
		if (!l) missing?.add(n);
		return l;
	};
	try {
		for (const t of language.tokenize(text, lookup)) {
			if (!(t.start >= 0 && t.end > t.start && t.end <= text.length)) {
				warn(tag, `language "${name}": token out of range ${JSON.stringify(t)}`);
				continue;
			}
			if (!TOKEN_TYPES.has(t.type)) {
				warn(tag, `language "${name}": unknown token type "${t.type}"`);
				continue;
			}
			out.push(t);
		}
	} catch (err) {
		console.error(`<${tag}>: language "${name}" failed to tokenize`, err);
		return [];
	}
	return out;
}
