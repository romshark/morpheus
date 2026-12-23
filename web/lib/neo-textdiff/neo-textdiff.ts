// The diff renders into the shadow root, out of a morph's reach, as a flat
// run of parts: equal text, and changes that each hold a delete and an insert.
// Inside a delete or insert, each whitespace or invisible character is an
// element of its own, which page CSS can select. The page's CSS decides how
// the parts look and which of them show. Code highlighting adds ranges to the
// document's CSS.highlights, as <neo-codearea> does, and never touches the DOM.

import {
	type CodeLanguage,
	type CodeToken,
	checkLanguage,
	codeTokens,
	defineLanguage,
	highlight,
	languageNamed,
	type Mark,
	registry,
	segAt,
	showMarks,
	type TextSeg,
	TOKEN_CSS,
	unwatchLanguage,
	warn as warnTag,
	watchLanguage,
} from "../code-language";
import { boolAttr } from "../command";
import { attachHostStyle, type HostStyle } from "../host-style";
import { setState } from "../internal-state";
import { observeNear, unobserveNear } from "../near-view";
import css from "./neo-textdiff.css";

type Granularity = "char" | "word" | "line";

type Change = { kind: "change"; del: string[]; ins: string[] };
type Item = { kind: "equal"; tokens: string[] } | Change;

// A Seg is 1 text node of the diff, at text[start:end] of its side.
type Seg = TextSeg<Text>;

const TAG = "neo-textdiff";
const GRANULARITIES = new Set<string>(["char", "word", "line"]);

// MARKED matches 1 whitespace, control or format character, "\r\n" whole.
// ZWJ and ZWNJ join the characters around them, as in emoji sequences, which
// a split would break. Every other control and format character is a grapheme
// of its own.
const MARKED = /\r\n|(?![\u200c\u200d])[\s\p{Cc}\p{Cf}]/gu;

const MARK_PARTS: Record<string, string> = {
	" ": "whitespace space",
	"\t": "whitespace tab",
	"\n": "whitespace newline",
	"\r\n": "whitespace newline",
	"\r": "whitespace newline",
	"\u2028": "whitespace newline",
	"\u2029": "whitespace newline",
	"\u00a0": "whitespace nbsp",
	"\u2007": "whitespace nbsp",
	"\u202f": "whitespace nbsp",
	// JavaScript's \s counts the byte order mark, a zero-width no-break space.
	"\ufeff": "invisible",
};

// lineNumber returns the number of a line of side. A screen reader reads the
// line without it, as in <neo-codearea>.
function lineNumber(side: "before" | "after", n: number): HTMLElement {
	const s = document.createElement("span");
	s.setAttribute("part", `line-number ${side}`);
	s.setAttribute("aria-hidden", "true");
	s.textContent = String(n);
	return s;
}

function markPart(ch: string): string {
	return MARK_PARTS[ch] ?? (/\s/.test(ch) ? "whitespace" : "invisible");
}

// markText fills el with text, each MARKED character in a span of its own.
// Only changed text is marked, which keeps the element count of a long equal
// run at 1.
function markText(el: HTMLElement, text: string): void {
	let last = 0;
	for (const m of text.matchAll(MARKED)) {
		if (m.index > last) el.append(text.slice(last, m.index));
		const s = document.createElement("span");
		s.setAttribute("part", markPart(m[0]));
		s.textContent = m[0];
		el.append(s);
		last = m.index + m[0].length;
	}
	if (last < text.length) el.append(text.slice(last));
}

// whitespaceOnly reports whether a change only adds, removes or replaces
// whitespace, as when re-indenting a line.
function whitespaceOnly(c: Change): boolean {
	return c.del.join("").replace(/\s+/g, "") === c.ins.join("").replace(/\s+/g, "");
}

// spacingOnly reports whether change k only changes the kind or amount of
// whitespace: its 2 sides match once every whitespace run collapses to 1
// space. A run reaches into the text around the change, and the start and end
// of the text count as whitespace, which covers indentation and trailing
// spaces. Whitespace that appears between 2 other characters, as in "icecream"
// to "ice cream", does not match.
function spacingOnly(items: Item[], k: number): boolean {
	const side = (s: "del" | "ins"): string => {
		const tokens = (it: Item) => (it.kind === "equal" ? it.tokens : it[s]);
		let before = true;
		for (let i = k - 1; i >= 0; i--) {
			const t = tokens(items[i]);
			if (t.length > 0) {
				before = /\s$/.test(t[t.length - 1]);
				break;
			}
		}
		let after = true;
		for (let i = k + 1; i < items.length; i++) {
			const t = tokens(items[i]);
			if (t.length > 0) {
				after = /^\s/.test(t[0]);
				break;
			}
		}
		const text = (items[k] as Change)[s].join("");
		return `${before ? " " : ""}${text}${after ? " " : ""}`.replace(/\s+/g, " ");
	};
	return side("del") === side("ins");
}

// The Myers trace takes O(D^2) memory for D edits, 16 MB at 2000. Past it the
// whole differing middle shows as 1 change.
const MAX_EDITS = 2000;

const EQUAL = 0;
const DELETE = 1;
const INSERT = 2;
// PAIR replaces a[i] with b[j], 2 tokens equal apart from whitespace.
const PAIR = 3;

const SHEET = new CSSStyleSheet();
SHEET.replaceSync(css + TOKEN_CSS);

const warn = (msg: string) => warnTag(TAG, msg);

const segmenters = new Map<string, Intl.Segmenter>();

// tokenize splits text into the units the diff compares. Graphemes keep an
// emoji with its modifiers whole. Intl.Segmenter finds words also in scripts
// without spaces, such as Chinese and Thai.
function tokenize(text: string, g: Granularity): string[] {
	if (g === "line") return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
	const kind = g === "char" ? "grapheme" : "word";
	if (typeof Intl.Segmenter !== "function") {
		return kind === "word" ? (text.match(/[\p{L}\p{M}\p{N}_]+|\s+|./gsu) ?? []) : Array.from(text);
	}
	let seg = segmenters.get(kind);
	if (!seg) {
		seg = new Intl.Segmenter(undefined, { granularity: kind });
		segmenters.set(kind, seg);
	}
	return Array.from(seg.segment(text), (s) => s.segment);
}

// myers returns the shortest edit script from a to b, 1 op per step, or null
// past MAX_EDITS. See Myers, "An O(ND) Difference Algorithm and Its
// Variations", 1986.
function myers(a: Int32Array, b: Int32Array): number[] | null {
	const n = a.length;
	const m = b.length;
	const max = Math.min(n + m, MAX_EDITS);
	const off = max + 1;
	const v = new Int32Array(2 * max + 3);
	// trace[d] holds v[off-d-1 .. off+d+1] as step d starts.
	const trace: Int32Array[] = [];
	let end = -1;
	search: for (let d = 0; d <= max; d++) {
		trace.push(v.slice(off - d - 1, off + d + 2));
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
			let y = x - k;
			while (x < n && y < m && a[x] === b[y]) {
				x++;
				y++;
			}
			v[off + k] = x;
			if (x >= n && y >= m) {
				end = d;
				break search;
			}
		}
	}
	if (end < 0) return null;
	const ops: number[] = [];
	let x = n;
	let y = m;
	for (let d = end; d >= 0; d--) {
		const t = trace[d];
		const k = x - y;
		const down = k === -d || (k !== d && t[k + d] < t[k + d + 2]);
		const pk = down ? k + 1 : k - 1;
		const px = t[pk + d + 1];
		const py = px - pk;
		while (x > px && y > py) {
			ops.push(EQUAL);
			x--;
			y--;
		}
		if (d > 0) ops.push(down ? INSERT : DELETE);
		x = px;
		y = py;
	}
	return ops.reverse();
}

const replaceAll = (n: number, m: number) => Array<number>(n).fill(DELETE).concat(Array<number>(m).fill(INSERT));

// editScript returns the ops from a to b: the common start and end as equal,
// Myers between them. It returns null past MAX_EDITS.
function editScript(a: Int32Array, b: Int32Array): number[] | null {
	const max = Math.min(a.length, b.length);
	let pre = 0;
	while (pre < max && a[pre] === b[pre]) pre++;
	let suf = 0;
	while (suf < max - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
	const ma = a.subarray(pre, a.length - suf);
	const mb = b.subarray(pre, b.length - suf);
	let mid: number[] | null = null;
	if (ma.length > 0 && mb.length > 0) {
		// Without a token in common Myers would run to MAX_EDITS for nothing.
		const inB = new Set(mb);
		if (ma.some((t) => inB.has(t))) {
			mid = myers(ma, mb);
			if (!mid) return null;
		}
	}
	mid ??= replaceAll(ma.length, mb.length);
	return Array<number>(pre).fill(EQUAL).concat(mid, Array<number>(suf).fill(EQUAL));
}

// anchor aligns the tokens that key maps to a value >= 0, then fills the gap
// before each aligned pair with gapScript. An aligned pair of different tokens
// becomes PAIR. Past MAX_EDITS, all of a and b is 1 change: a gap that holds
// all of them would only run Myers to MAX_EDITS again.
function anchor(
	a: Int32Array,
	b: Int32Array,
	key: (id: number) => number,
	gapScript: (a: Int32Array, b: Int32Array) => number[],
): number[] {
	const ka: number[] = [];
	const kb: number[] = [];
	for (let i = 0; i < a.length; i++) if (key(a[i]) >= 0) ka.push(i);
	for (let i = 0; i < b.length; i++) if (key(b[i]) >= 0) kb.push(i);
	const top = editScript(
		Int32Array.from(ka, (i) => key(a[i])),
		Int32Array.from(kb, (i) => key(b[i])),
	);
	if (!top) return replaceAll(a.length, b.length);
	const ops: number[] = [];
	let pa = 0;
	let pb = 0;
	const gap = (ea: number, eb: number) => {
		const ga = a.subarray(pa, ea);
		const gb = b.subarray(pb, eb);
		// Most gaps are the same single space between 2 aligned words.
		if (ga.length === gb.length && ga.every((t, k) => t === gb[k])) {
			for (let k = 0; k < ga.length; k++) ops.push(EQUAL);
			return;
		}
		for (const op of gapScript(ga, gb)) ops.push(op);
	};
	let x = 0;
	let y = 0;
	for (const op of top) {
		if (op === DELETE) x++;
		else if (op === INSERT) y++;
		else {
			const i = ka[x++];
			const j = kb[y++];
			gap(i, j);
			ops.push(a[i] === b[j] ? EQUAL : PAIR);
			pa = i + 1;
			pb = j + 1;
		}
	}
	gap(a.length, b.length);
	return ops;
}

// diff aligns in 3 passes, each in the gaps the one before left:
//  1. Tokens that aren't blank, exactly. A run of spaces or an empty line then
//     never takes the place of a word or a line, as it would in "a b  c" to
//     "a  b c", which has both "b" and "  " in common.
//  2. Lines that aren't blank, apart from whitespace. A re-indented line then
//     pairs with its old self as a change of its own, not merged into the
//     changed lines around it. Graphemes and words hold no inner whitespace,
//     which makes the pass a no-op for them.
//  3. All tokens, exactly, which aligns the blank ones.
function diff(a: string[], b: string[], lines: boolean): Item[] {
	const ids = new Map<string, number>();
	const blank: boolean[] = [];
	const looseIds = new Map<string, number>();
	const loose: number[] = [];
	const id = (t: string) => {
		let i = ids.get(t);
		if (i === undefined) {
			i = ids.size;
			ids.set(t, i);
			// trim strips the same characters as \s.
			blank[i] = t.trim() === "";
			if (lines) {
				const k = t.replace(/\s+/g, "");
				let l = looseIds.get(k);
				if (l === undefined) {
					l = looseIds.size;
					looseIds.set(k, l);
				}
				loose[i] = l;
			}
		}
		return i;
	};
	const ia = Int32Array.from(a, id);
	const ib = Int32Array.from(b, id);
	const exact = (t: number) => (blank[t] ? -1 : t);
	const relaxed = (t: number) => (blank[t] ? -1 : loose[t]);
	const all = (ga: Int32Array, gb: Int32Array) => editScript(ga, gb) ?? replaceAll(ga.length, gb.length);
	const ops = anchor(ia, ib, exact, lines ? (ga, gb) => anchor(ga, gb, relaxed, all) : all);

	// A run of PAIR ops is a change of its own, also beside other changes. Pairs
	// that only change the kind or amount of whitespace run apart from pairs
	// that add or remove it, which lets spacingOnly flag each run. A line pair
	// is bounded by line breaks or the text's ends, which makes trimming its
	// collapsed whitespace the same test.
	const spacing = (x: string, y: string) => x.replace(/\s+/g, " ").trim() === y.replace(/\s+/g, " ").trim();
	const out: Item[] = [];
	let open: Change | null = null;
	// group is 0 for other changes, 1 for pairs, 2 for spacing-only pairs.
	let group = 0;
	let i = 0;
	let j = 0;
	for (const op of ops) {
		if (op === EQUAL) {
			open = null;
			const last = out.at(-1);
			if (last?.kind === "equal") last.tokens.push(a[i]);
			else out.push({ kind: "equal", tokens: [a[i]] });
			i++;
			j++;
			continue;
		}
		const g = op !== PAIR ? 0 : spacing(a[i], b[j]) ? 2 : 1;
		if (!open || group !== g) {
			open = { kind: "change", del: [], ins: [] };
			group = g;
			out.push(open);
		}
		if (op !== INSERT) open.del.push(a[i++]);
		if (op !== DELETE) open.ins.push(b[j++]);
	}
	return out;
}

const length = (tokens: string[]) => tokens.reduce((n, t) => n + t.length, 0);

// absorb merges an equal run between 2 changes into them when it is shorter
// than both changes. "quick brown" to "slow red" then shows as 1 replacement,
// not 2 around a kept space. diff-match-patch's semantic cleanup uses a
// similar rule, with "no longer than", which also swallows a kept word as long
// as its neighbors. A whitespace-only change stays apart, which keeps the kept
// words around it out of it.
function absorb(items: Item[]): Item[] {
	const out: Item[] = [];
	for (const it of items) {
		out.push(it);
		while (out.length >= 3) {
			const [c1, eq, c2] = out.slice(-3);
			if (c1.kind !== "change" || eq.kind !== "equal" || c2.kind !== "change") break;
			if (whitespaceOnly(c1) || whitespaceOnly(c2)) break;
			const n = length(eq.tokens);
			if (n >= Math.max(length(c1.del), length(c1.ins)) || n >= Math.max(length(c2.del), length(c2.ins))) break;
			out.splice(-3, 3, {
				kind: "change",
				del: [...c1.del, ...eq.tokens, ...c2.del],
				ins: [...c1.ins, ...eq.tokens, ...c2.ins],
			});
		}
	}
	return out;
}

// paint adds a mark for each part of a token that lies in segs, which are
// sorted and don't overlap.
function paint(marks: Mark[], tokens: CodeToken[], segs: Seg[]): void {
	for (const t of tokens) {
		for (let i = segAt(segs, t.start, false); i < segs.length && segs[i].start < t.end; i++) {
			const { node, start, end } = segs[i];
			const range = new StaticRange({
				startContainer: node,
				startOffset: Math.max(t.start, start) - start,
				endContainer: node,
				endOffset: Math.min(t.end, end) - start,
			});
			marks.push([highlight(t.type), range]);
		}
	}
}

export class NeoTextdiff extends HTMLElement {
	static readonly observedAttributes = ["before", "after", "granularity", "loading", "language", "line-numbers"];

	// defineLanguage registers language under name for every element and
	// <neo-codearea> with language="name", also those already on the page.
	static defineLanguage(name: string, language: CodeLanguage): void {
		defineLanguage(TAG, name, language);
	}

	#internals: ElementInternals;
	#root: ShadowRoot;
	#queued = false;
	// The inputs of the diff shown, null while none is.
	#before: string | null = null;
	#after: string | null = null;
	#granularity: Granularity | null = null;
	#numbered = false;
	#hostStyle: HostStyle;
	// A lazy diff computes once near, before scrolling reaches it. A diff
	// shows its code highlights only while near.
	#near = false;
	#onNear = (near: boolean) => {
		this.#near = near;
		if (near && this.#pending) this.#render();
		this.#syncMarks();
	};
	#pending = false;
	#marks: Mark[] = [];
	#marksShown = false;
	// The language of #marks, undefined while the diff shown has none.
	#painted: CodeLanguage | null | undefined;

	constructor() {
		super();
		this.#internals = this.attachInternals();
		this.#root = this.attachShadow({ mode: "open" });
		this.#root.adoptedStyleSheets = [SHEET];
		this.#hostStyle = attachHostStyle(this.#root);
	}

	connectedCallback() {
		watchLanguage(this, () => this.#paintTokens());
		this.#schedule();
		checkLanguage(TAG, "NeoTextdiff", this.getAttribute("language"));
	}

	disconnectedCallback() {
		unwatchLanguage(this);
		this.#observeNear(false);
		this.#syncMarks();
	}

	// A morph sets before and after 1 by 1. The diff runs once for both.
	attributeChangedCallback(name: string, _old: string | null, value: string | null) {
		this.#schedule();
		if (name === "language" && this.isConnected) checkLanguage(TAG, "NeoTextdiff", value);
	}

	#schedule() {
		if (this.#queued) return;
		this.#queued = true;
		queueMicrotask(() => {
			this.#queued = false;
			this.#render();
		});
	}

	#readGranularity(): Granularity {
		const g = this.getAttribute("granularity");
		if (g === null || g === "") return "word";
		if (GRANULARITIES.has(g)) return g as Granularity;
		warn(`granularity="${g}" is not one of char, word, line; using word`);
		return "word";
	}

	#readLazy(): boolean {
		const v = this.getAttribute("loading");
		if (v === null || v === "" || v === "eager") return false;
		if (v === "lazy") return true;
		warn(`loading="${v}" is not one of lazy, eager; using eager`);
		return false;
	}

	#setPending(on: boolean) {
		this.#pending = on;
		setState(this.#internals, "pending", on);
	}

	// Inside a scroll container, a lazy diff computes before scrolling reaches
	// it, not on the frame it shows.
	#observeNear(on: boolean) {
		if (on) {
			observeNear(this, this.#onNear, true);
		} else {
			unobserveNear(this);
			this.#near = false;
		}
	}

	#render() {
		const before = this.getAttribute("before") ?? "";
		const after = this.getAttribute("after") ?? "";
		const g = this.#readGranularity();
		const lineNumbers = boolAttr(this, "line-numbers", false);
		if (lineNumbers && g !== "line") warn(`line-numbers needs granularity="line"`);
		const numbered = lineNumbers && g === "line";
		setState(this.#internals, "changed", before !== after);
		const lazy = this.#readLazy();
		this.#observeNear(this.isConnected && (lazy || this.hasAttribute("language")));
		if (before === this.#before && after === this.#after && g === this.#granularity && numbered === this.#numbered) {
			this.#setPending(false);
			this.#paintTokens();
			return;
		}
		if (lazy && !this.#near) {
			// The after text keeps the height close to the diff's and stays
			// findable in the page.
			if (!this.#pending || this.#root.textContent !== after) this.#root.replaceChildren(after);
			this.#setPending(true);
			this.#painted = undefined;
			this.#setMarks([]);
			return;
		}
		this.#setPending(false);
		this.#before = before;
		this.#after = after;
		this.#granularity = g;
		this.#numbered = numbered;

		let items: Item[];
		if (before === after) {
			items = before ? [{ kind: "equal", tokens: g === "line" ? tokenize(before, g) : [before] }] : [];
		} else {
			items = diff(tokenize(before, g), tokenize(after, g), g === "line");
			if (g !== "line") items = absorb(items);
		}

		// A line is 1 element, which lets page CSS lay lines out as blocks or
		// grid rows. Other units join into 1 element per run. A numbered line
		// starts with its number in the before text, the after text or both.
		let lineBefore = 0;
		let lineAfter = 0;
		const add = (parent: Node, tag: string, part: string, tokens: string[], mark: boolean) => {
			if (tokens.length === 0) return;
			for (const text of g === "line" ? tokens : [tokens.join("")]) {
				const el = document.createElement(tag);
				el.setAttribute("part", part);
				if (numbered) {
					if (tag !== "ins") el.append(lineNumber("before", ++lineBefore));
					if (tag !== "del") el.append(lineNumber("after", ++lineAfter));
				}
				if (mark) markText(el, text);
				else el.append(text);
				parent.appendChild(el);
			}
		};
		const frag = document.createDocumentFragment();
		for (const [k, it] of items.entries()) {
			if (it.kind === "equal") {
				add(frag, "span", "equal", it.tokens, false);
				continue;
			}
			let ws = "";
			if (whitespaceOnly(it)) ws = spacingOnly(items, k) ? " whitespace-only spacing-only" : " whitespace-only";
			const c = document.createElement("span");
			c.setAttribute("part", `change${ws}`);
			add(c, "del", `delete${ws}`, it.del, true);
			add(c, "ins", `insert${ws}`, it.ins, true);
			frag.appendChild(c);
		}
		if (numbered) {
			const digits = String(Math.max(lineBefore, lineAfter, 1)).length;
			this.#hostStyle.setProperty("--neo-textdiff-digits", String(digits));
		} else {
			this.#hostStyle.removeProperty("--neo-textdiff-digits");
		}
		this.#root.replaceChildren(frag);
		this.#painted = undefined;
		this.#paintTokens();
	}

	// #paintTokens highlights the code of the diff shown. Deleted text takes
	// the tokens of before, equal and inserted text those of after.
	#paintTokens() {
		if (!registry || this.#pending || this.#before === null || this.#after === null) return;
		const name = this.getAttribute("language") ?? "";
		const lang = languageNamed(name) ?? null;
		if (lang === this.#painted) return;
		this.#painted = lang;
		const marks: Mark[] = [];
		if (lang) {
			const del: Seg[] = [];
			const kept: Seg[] = [];
			let a = 0;
			let b = 0;
			const walker = document.createTreeWalker(this.#root, NodeFilter.SHOW_TEXT);
			for (let n = walker.nextNode(); n; n = walker.nextNode()) {
				const node = n as Text;
				if (node.parentElement?.part.contains("line-number")) continue;
				const len = node.data.length;
				const side = node.parentElement?.closest("del, ins")?.localName;
				if (side === "del") {
					del.push({ node, start: a, end: a + len });
					a += len;
					continue;
				}
				kept.push({ node, start: b, end: b + len });
				b += len;
				if (side !== "ins") a += len;
			}
			if (del.length > 0) paint(marks, codeTokens(TAG, name, lang, this.#before), del);
			paint(marks, codeTokens(TAG, name, lang, this.#after), kept);
		}
		this.#setMarks(marks);
	}

	#setMarks(next: Mark[]) {
		if (this.#marksShown) showMarks(this.#marks, false);
		this.#marks = next;
		this.#marksShown = false;
		this.#syncMarks();
	}

	#syncMarks() {
		const on = this.#near && this.isConnected;
		if (on === this.#marksShown) return;
		this.#marksShown = on;
		showMarks(this.#marks, on);
	}
}

if (!customElements.get(TAG)) {
	customElements.define(TAG, NeoTextdiff);
}
