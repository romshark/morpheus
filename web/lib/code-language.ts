// <neo-codearea> and <neo-textdiff> share 1 language registry and 1
// Highlight per token type. A language defined through either element serves
// both, and both color a token type from the same variable.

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

// CodeLanguage.tokenize is a pure function of the whole text. The elements
// run it again on every change of the text.
export interface CodeLanguage {
	tokenize(text: string): Iterable<CodeToken>;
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

// TOKEN_CSS colors each token type from the variable of its name. The rules
// are spelled out because the bundle builder finds the variables a module
// reads in its source, and ships the sheet that sets them.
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
const users = new Map<Element, () => void>();

// Without the API the elements still work, unhighlighted.
export const registry: HighlightRegistry | undefined = "highlights" in CSS ? CSS.highlights : undefined;
const highlights = new Map<string, Highlight>();

// highlight returns the Highlight named neo-code-<name>. Call it only when
// registry is set.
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

// showMarks adds marks to their highlights, or deletes them.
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

// segAt returns the index of the first of segs, sorted and apart, that ends
// after i, or at i with atEnd. It returns segs.length when none does.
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

// defineLanguage registers language under name and repaints the elements
// that name it.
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
	for (const [el, repaint] of users) if (el.getAttribute("language") === name) repaint();
}

export function languageNamed(name: string): CodeLanguage | undefined {
	return languages.get(name);
}

// watchLanguage calls repaint when the language that el's language attribute
// names is defined, until unwatchLanguage(el).
export function watchLanguage(el: Element, repaint: () => void): void {
	users.set(el, repaint);
}

export function unwatchLanguage(el: Element): void {
	users.delete(el);
}

// checkLanguage warns once the page has loaded without the language name. A
// language script may load after the bundle. definer names the class whose
// defineLanguage the message points to.
export function checkLanguage(tag: string, definer: string, name: string | null): void {
	if (!name || languages.has(name)) return;
	const check = () => {
		if (!languages.has(name)) warn(tag, `language "${name}" is not defined (${definer}.defineLanguage)`);
	};
	if (document.readyState === "complete") setTimeout(check);
	else window.addEventListener("load", check, { once: true });
}

// codeTokens returns the valid tokens language finds in text. It warns about
// the others and returns none when tokenize throws.
export function codeTokens(tag: string, name: string, language: CodeLanguage | undefined, text: string): CodeToken[] {
	const out: CodeToken[] = [];
	if (!language) return out;
	try {
		for (const t of language.tokenize(text)) {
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
