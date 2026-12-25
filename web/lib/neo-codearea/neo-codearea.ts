// The text is 1 contenteditable="plaintext-only" element in a shadow root,
// out of a morph's reach. The browser edits it, which keeps its caret, IME,
// clipboard and undo history. Highlighting adds ranges to the document's
// CSS.highlights and never touches the DOM. Languages come from outside, through
// NeoCodearea.defineLanguage, which keeps the kit free of any grammar.

import { setAriaRef } from "../aria-ref";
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
import { nameFromLabel } from "../label-name";
import { observeNear, unobserveNear } from "../near-view";
import css from "./neo-codearea.css";

export type { CodeLanguage, CodeToken, CodeTokenType } from "../code-language";

interface Span {
	start: number;
	end: number;
}

// A Seg with pre and post is a line break the DOM shows as a block boundary,
// with no "\n" or <br>. pre and post are the DOM points before and after it.
// Firefox 162 puts the line of an insertParagraph in a <div>.
interface Seg extends TextSeg {
	pre?: [Node, number];
	post?: [Node, number];
}

// WebKit 26.5 puts a tab it inserts after a line break in a <span>.
const isBlock = (n: Node | null): n is Element =>
	n?.nodeType === Node.ELEMENT_NODE && n.nodeName !== "BR" && n.nodeName !== "SPAN";

type Marks = Mark[];

const TAG = "neo-codearea";
const MARK = "neo-code-mark";
const CHANGE_DELAY_MS = 200;

// The gutter's least width in digits, which the stand-in before upgrade also reserves.
// With 1, a text of 10 to 99 lines moves 1ch at upgrade (7.3 px in Chrome 159)
// and when its 10th line is typed.
const MIN_DIGITS = 2;

// whole returns the whole number in v, else -1.
const whole = (v: string | null): number => (v !== null && /^\s*\d+\s*$/.test(v) ? Number(v) : -1);

const CLOSER: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const OPENERS = new Set(Object.keys(CLOSER));
const BRACKETS = new Set([...OPENERS, ...Object.values(CLOSER)]);

// A text of more lines registers ranges and numbers lines only near the visible part.
// With all 200k ranges of 20000 lines of JavaScript registered,
// a keystroke spent 297 ms outside script in Chrome 159, and 45 ms with the window's.
// The window reaches MARGIN viewport heights past the visible part,
// and moves once the visible part comes within SLACK of its edge.
const WINDOW_MIN_LINES = 200;
const MARGIN = 0.5;
const SLACK = 0.25;

// bisect returns the first index below n where past holds, else n.
// past must hold from some index on.
function bisect(n: number, past: (i: number) => boolean): number {
	let lo = 0;
	let hi = n;
	while (lo < hi) {
		const m = (lo + hi) >> 1;
		if (past(m)) hi = m;
		else lo = m + 1;
	}
	return lo;
}

// search returns the index of the first of the ascending numbers in a that
// is at least v, else a.length.
const search = (a: number[], v: number): number => bisect(a.length, (i) => a[i] >= v);

const SHEET = new CSSStyleSheet();
SHEET.replaceSync(css + TOKEN_CSS);

const warn = (msg: string) => warnTag(TAG, msg);

// mapSpans moves spans in `from` to the same characters in `to`,
// taking the difference as 1 edited region between a common prefix and suffix.
// A span that overlaps the region is dropped.
function mapSpans(spans: Span[], from: string, to: string): Span[] {
	if (from === to) return spans;
	const max = Math.min(from.length, to.length);
	let p = 0;
	while (p < max && from.charCodeAt(p) === to.charCodeAt(p)) p++;
	let s = 0;
	while (s < max - p && from.charCodeAt(from.length - 1 - s) === to.charCodeAt(to.length - 1 - s)) s++;
	const editEnd = from.length - s;
	const delta = to.length - from.length;
	const out: Span[] = [];
	for (const sp of spans) {
		if (sp.end <= p && sp.start < p) out.push(sp);
		else if (sp.start >= editEnd) out.push({ start: sp.start + delta, end: sp.end + delta });
	}
	return out;
}

export class NeoCodearea extends HTMLElement {
	static readonly formAssociated = true;

	static readonly observedAttributes = [
		"value",
		"language",
		"readonly",
		"line-numbers",
		"wrap",
		"tab",
		"indent",
		"spellcheck",
		"aria-label",
		"aria-labelledby",
		"aria-describedby",
	];

	// defineLanguage registers language under name for every editor and
	// <neo-textdiff> with language="name", also those already on the page.
	static defineLanguage(name: string, language: CodeLanguage): void {
		defineLanguage(TAG, name, language);
	}

	// The page's error marks are <neo-code-mark> children, which no slot
	// renders. Like a new value, they apply only while no edit is pending.
	static #markObserver = new MutationObserver((records) => {
		const eds = new Set<NeoCodearea>();
		for (const r of records) {
			let n: Node | null = r.target;
			while (n && !(n instanceof NeoCodearea)) n = n.parentNode;
			if (n) eds.add(n as NeoCodearea);
		}
		for (const ed of eds) if (!ed.#pending) ed.#paintDiagnostics(ed.#readMarks());
	});

	// The observer skips an editor already measured at this size.
	static #lineObserver = new ResizeObserver((entries) => {
		const eds: NeoCodearea[] = [];
		for (const e of entries) {
			// The content's root is the box's, inside the editor's.
			const box = (e.target.getRootNode() as ShadowRoot).host;
			const ed = (box.getRootNode() as ShadowRoot).host as NeoCodearea;
			const b = e.borderBoxSize[0];
			if (ed.#linesBox !== `${b.inlineSize}x${b.blockSize}`) {
				ed.#linesStale = true;
				eds.push(ed);
			}
		}
		NeoCodearea.#layoutLines(eds);
	});

	// All editors share 1 frame, which reads every rect before it writes any
	// gutter. A read after a write forces a layout: 210 ms for 1000 editors in
	// Chrome 159 (/debug-codearea-perf/, Rotate texts).
	static #due = new Set<NeoCodearea>();
	static #frame = 0;

	static #schedule(ed: NeoCodearea) {
		NeoCodearea.#due.add(ed);
		NeoCodearea.#frame ||= requestAnimationFrame(() => {
			NeoCodearea.#frame = 0;
			const eds = [...NeoCodearea.#due].filter((ed) => ed.isConnected);
			NeoCodearea.#due.clear();
			NeoCodearea.#layoutLines(eds);
		});
	}

	static #layoutLines(eds: NeoCodearea[]) {
		const due = eds.filter(
			(ed) => ed.#inView && ((ed.#linesStale && boolAttr(ed, "line-numbers", true)) || ed.#windowStale),
		);
		const plans = due.map((ed) => {
			const win = ed.#windowStale ? ed.#measureWindow() : ed.#window;
			const moved = win[0] !== ed.#window[0] || win[1] !== ed.#window[1];
			const numbered = boolAttr(ed, "line-numbers", true);
			return { win, moved, tops: numbered && (ed.#linesStale || moved) ? ed.#measureLines(win) : null };
		});
		due.forEach((ed, i) => {
			const { win, moved, tops } = plans[i];
			if (ed.#windowStale) ed.#windowMeasured = ed.#lines.length > WINDOW_MIN_LINES;
			ed.#windowStale = false;
			if (moved) {
				ed.#window = win;
				ed.#paintWindow();
			}
			if (tops) {
				ed.#linesStale = false;
				ed.#renderLines(win[0], tops);
			}
		});
	}

	// The editors in view. A scroll moves the windows of those past
	// WINDOW_MIN_LINES.
	static #near = new Set<NeoCodearea>();

	static #onScroll = () => {
		for (const ed of NeoCodearea.#near) {
			if (ed.#lines.length <= WINDOW_MIN_LINES) continue;
			ed.#windowStale = true;
			NeoCodearea.#schedule(ed);
		}
	};

	static {
		document.addEventListener("scroll", NeoCodearea.#onScroll, { capture: true, passive: true });
		window.addEventListener("resize", NeoCodearea.#onScroll, { passive: true });
	}

	#internals: ElementInternals;
	#root: ShadowRoot;
	#textRoot: ShadowRoot;
	#gutter: HTMLElement;
	#content: HTMLElement;
	// The text nodes, <br> elements and block breaks of the content.
	#segs: Seg[] = [];
	// #text is the content as shown. #full also holds the trailing "\n" the
	// browser keeps as a placeholder for an empty last line.
	#text = "";
	#full = "";
	// #serverText is the last text the page knows, which its marks refer to:
	// the last value applied or sent in a change.
	#serverText = "";
	// #default is the last value the page set, which a form reset restores.
	// The value attribute can't serve, because a change overwrites it.
	#default = "";
	#disabled = false;
	#pending = false;
	#timer = 0;
	#reflecting = false;
	#marks: Record<"tokens" | "match" | "diag", Marks> = { tokens: [], match: [], diag: [] };
	// The token marks of #marks.tokens by start node, in text order.
	#tokenMarks = new Map<Node, Mark[]>();
	#diag: Span[] = [];
	// The tokens of the whole text, by start, kept past WINDOW_MIN_LINES for
	// the window to move over.
	#tokens: CodeToken[] = [];
	// The offsets of the bracket tokens, ascending, and of each one's partner,
	// -1 when unmatched.
	#brackets: number[] = [];
	#partners: number[] = [];
	#spaces: number[] = [];
	// The offset where each line of #text starts.
	#lines: number[] = [0];
	// The first and last line with token ranges and numbers. Until measured,
	// the window of a long text starts at its top.
	#window: [number, number] = [0, WINDOW_MIN_LINES];
	#windowStale = false;
	#windowMeasured = false;
	#windowRoots: ShadowRoot[] = [];
	#measure: Range | null = null;
	// The content's border box at the last #measureLines, "" when unknown.
	#linesBox = "";
	#linesStale = true;
	// An editor far from view keeps its ranges out of CSS.highlights and
	// measures no lines. With all 28197 ranges of 1000 editors registered, a
	// frame took 1.2 s in WebKit 26.5, and rotating all texts 4.8 s in Firefox
	// 162 (/debug-codearea-perf/).
	#inView = false;
	#onNear = (near: boolean) => this.#setInView(near);
	#marksRead = false;
	#digits = MIN_DIGITS;
	// The indent step, found once per value the page sets. Found after each
	// edit, 1 indent of 2 lines at column 2 under a line at 0 would turn a
	// step of 2 into 4.
	#unit = "";
	// Escape was the last key. The Tab after it moves the focus, also with
	// tab="indent", which keeps the field from trapping a keyboard user.
	#escaped = false;
	// Attached only for wrap="off", which keeps a sheet per editor off pages
	// with hundreds of them.
	#hostStyle: HostStyle | null = null;

	constructor() {
		super();
		this.#internals = this.attachInternals();
		this.#root = this.attachShadow({ mode: "open", delegatesFocus: true });
		this.#root.adoptedStyleSheets = [SHEET];
		this.#gutter = document.createElement("div");
		this.#gutter.setAttribute("part", "gutter");
		this.#gutter.setAttribute("aria-hidden", "true");
		this.#content = document.createElement("div");
		this.#content.setAttribute("part", "content");
		this.#content.setAttribute("role", "textbox");
		this.#content.setAttribute("aria-multiline", "true");
		this.#content.setAttribute("spellcheck", "false");
		this.#content.tabIndex = 0;
		this.#content.textContent = "\n";
		this.#read();
		// The content is the child of a shadow root of its own. Under any other
		// parent, Chrome 159 and WebKit 26.5 insert a "\n" of insertText as a
		// <div>, and WebKit writes the last space of a blank line as &nbsp;.
		const box = document.createElement("div");
		box.setAttribute("data-neo-codearea-text", "");
		box.setAttribute("exportparts", "content");
		this.#textRoot = box.attachShadow({ mode: "open", delegatesFocus: true });
		this.#textRoot.adoptedStyleSheets = [SHEET];
		this.#textRoot.append(this.#content);
		// The grid sits on a frame, not on the host, whose display the page
		// owns and the global sheet sets to block.
		const frame = document.createElement("div");
		frame.setAttribute("data-neo-codearea-frame", "");
		frame.append(this.#gutter, box);
		this.#root.append(frame);
		this.#syncEditable();
		this.#content.addEventListener("keydown", this.#onKeyDown);
		this.#content.addEventListener("beforeinput", this.#onBeforeInput);
		this.#content.addEventListener("input", this.#onInput);
		this.#content.addEventListener("focus", this.#onFocus);
		this.#content.addEventListener("blur", this.#onBlur);
		NeoCodearea.#markObserver.observe(this, { childList: true, subtree: true, attributeFilter: ["start", "end"] });
	}

	get value(): string {
		return this.#text;
	}

	set value(v: string) {
		clearTimeout(this.#timer);
		this.#pending = false;
		this.#apply(String(v ?? ""));
	}

	connectedCallback() {
		watchLanguage(this, () => this.#paintTokens());
		nameFromLabel(this);
		this.#syncAria();
		this.#paintTokens();
		// The observer reports only changes. An upgrade finds the marks parsed.
		this.#paintDiagnostics(this.#marksRead ? this.#diag : this.#readMarks());
		this.#syncLineObserver();
		observeNear(this, this.#onNear);
		checkLanguage(TAG, "NeoCodearea", this.getAttribute("language"));
	}

	// A morph that moves the element with moveBefore keeps it connected.
	connectedMoveCallback() {}

	disconnectedCallback() {
		unwatchLanguage(this);
		this.#setMarks("match", []);
		unobserveNear(this);
		this.#setInView(false);
		NeoCodearea.#lineObserver.unobserve(this.#content);
		document.removeEventListener("selectionchange", this.#onSelection);
	}

	attributeChangedCallback(name: string, _old: string | null, value: string | null) {
		switch (name) {
			case "value":
				// Absent is no command. An edit pending wins over the page.
				if (value === null || this.#reflecting) break;
				this.#default = value;
				if (!this.#pending) this.#apply(value);
				break;
			case "language":
				this.#paintTokens();
				if (this.isConnected) checkLanguage(TAG, "NeoCodearea", value);
				break;
			case "readonly":
				this.#syncEditable();
				break;
			case "line-numbers":
				this.#syncLineObserver();
				this.#syncScrollPadding();
				break;
			case "wrap":
				// The stylesheets apply wrap="off". Without wrapping, lines take 1 row each.
				if (value !== null && value !== "soft" && value !== "off")
					warn(`wrap="${value}" is not one of soft, off; using soft`);
				this.#scheduleLines();
				this.#syncScrollPadding();
				break;
			case "tab":
				if (value !== null && value !== "focus" && value !== "indent")
					warn(`tab="${value}" is not one of focus, indent; using focus`);
				break;
			case "indent":
				if (value !== null && value !== "tab" && !(whole(value) >= 1 && whole(value) <= 8))
					warn(`indent="${value}" is neither tab nor 1 to 8 spaces; using the text's`);
				break;
			case "spellcheck":
				this.#content.setAttribute("spellcheck", value ?? "false");
				break;
			default:
				if (name === "aria-label" && value === null) nameFromLabel(this);
				this.#syncAria();
		}
	}

	// The browser calls it for the disabled attribute and for a disabled
	// <fieldset>, and leaves a disabled element out of the form data itself.
	formDisabledCallback(disabled: boolean) {
		this.#disabled = disabled;
		this.#syncEditable();
	}

	formResetCallback() {
		this.value = this.#default;
		if ((this.getAttribute("value") ?? "") !== this.#default) this.#reflect(this.#default);
	}

	#reflect(text: string) {
		this.#reflecting = true;
		this.setAttribute("value", text);
		this.#reflecting = false;
	}

	#apply(v: string) {
		if (v === this.#text) {
			this.#serverText = v;
			return;
		}
		const caret = this.#textRoot.activeElement === this.#content ? this.#caret() : null;
		this.#unit = "";
		// 1 text node per line. With 1 node for the whole text, a keystroke in
		// 1000 lines of JavaScript took 52 ms in Chrome 159, 12.2 s in Firefox 162
		// and 2.7 s in WebKit 26.5. Chrome spends time per highlight range in the
		// edited node.
		// The last node ends in the placeholder "\n" the browser itself adds for
		// an empty last line. Without it, Enter at the end inserts 2.
		this.#content.replaceChildren(...v.split("\n").map((line) => document.createTextNode(`${line}\n`)));
		this.#read();
		this.#serverText = v;
		this.#internals.setFormValue(v);
		this.#paintTokens();
		this.#paintDiagnostics(this.#readMarks());
		this.#scheduleLines();
		if (caret !== null) {
			const [node, offset] = this.#point(Math.min(caret, v.length), false);
			document.getSelection()?.collapse(node, offset);
		}
	}

	#onInput = () => {
		this.#read();
		this.#pending = true;
		this.#internals.setFormValue(this.#text);
		this.#paintTokens();
		this.#paintDiagnostics([]);
		this.#onSelection();
		this.#scheduleLines();
		clearTimeout(this.#timer);
		this.#timer = window.setTimeout(this.#commit, CHANGE_DELAY_MS);
		this.dispatchEvent(new CustomEvent(`${TAG}-input`, { bubbles: true, detail: { value: this.#text } }));
	};

	#commit = () => {
		clearTimeout(this.#timer);
		if (!this.#pending) return;
		this.#pending = false;
		const text = this.#text;
		this.#reflect(text);
		// The page's marks refer to #serverText. Moved to this text, they stay
		// right until the page answers, also when its answer leaves the marks
		// unchanged, which the observer never reports.
		this.#paintDiagnostics(mapSpans(this.#readMarks(), this.#serverText, text));
		this.#serverText = text;
		this.dispatchEvent(new CustomEvent(`${TAG}-change`, { bubbles: true, detail: { value: text } }));
	};

	#onFocus = () => {
		document.addEventListener("selectionchange", this.#onSelection);
	};

	#onBlur = () => {
		this.#escaped = false;
		document.removeEventListener("selectionchange", this.#onSelection);
		this.#setMarks("match", []);
		this.#commit();
	};

	// #read rebuilds the text and its segments from the content. Browsers
	// split the text into several nodes and write line breaks as "\n", <br>
	// or a block. A last line break shows no line of its own, which is why the
	// text leaves it out.
	#read() {
		const segs: Seg[] = [];
		let full = "";
		const walk = (parent: Node) => {
			let i = 0;
			let prev: Node | null = null;
			for (let n = parent.firstChild; n; prev = n, n = n.nextSibling, i++) {
				// As in rendering, a block and the node after it start a line.
				const block = isBlock(n);
				const after = isBlock(prev);
				if ((block || after) && full !== "" && !full.endsWith("\n")) {
					const pre: [Node, number] = after ? [prev as Node, (prev as Node).childNodes.length] : [parent, i];
					const post: [Node, number] = block ? [n, 0] : [parent, i];
					segs.push({ node: n, start: full.length, end: full.length + 1, pre, post });
					full += "\n";
				}
				if (n.nodeType === Node.TEXT_NODE) {
					const data = (n as Text).data;
					segs.push({ node: n, start: full.length, end: full.length + data.length });
					full += data;
				} else if (n.nodeName === "BR") {
					segs.push({ node: n, start: full.length, end: full.length + 1 });
					full += "\n";
				} else {
					walk(n);
				}
			}
		};
		walk(this.#content);
		this.#segs = segs;
		this.#full = full;
		this.#text = full.endsWith("\n") ? full.slice(0, -1) : full;
		// The gutter fits the widest number. Set here and not in #renderLines,
		// where the resize it causes would be a ResizeObserver loop.
		const lines = [0];
		for (let i = this.#text.indexOf("\n"); i !== -1; i = this.#text.indexOf("\n", i + 1)) lines.push(i + 1);
		this.#lines = lines;
		const digits = Math.max(MIN_DIGITS, String(lines.length).length);
		if (digits !== this.#digits || !this.#gutter.style.minWidth) {
			this.#digits = digits;
			this.#gutter.style.minWidth = `${digits}ch`;
			this.#syncScrollPadding();
		}
	}

	// #point returns the DOM boundary point at text offset i. A start point
	// takes the node that begins at i, an end point the node that ends there.
	#point(i: number, end: boolean): [Node, number] {
		const seg = this.#segs[segAt(this.#segs, i, end)];
		if (!seg) return [this.#content, this.#content.childNodes.length];
		if (seg.pre && seg.post) return i > seg.start ? seg.post : seg.pre;
		if (seg.node.nodeType === Node.TEXT_NODE) return [seg.node, Math.max(0, i - seg.start)];
		const parent = seg.node.parentNode as Node;
		const index = Array.prototype.indexOf.call(parent.childNodes, seg.node);
		return [parent, i > seg.start ? index + 1 : index];
	}

	// #offset returns the text offset of a DOM boundary point in the content.
	#offset(node: Node, offset: number): number {
		const segs = this.#segs;
		const len = this.#text.length;
		let at = node;
		let delta = offset;
		if (node.nodeType !== Node.TEXT_NODE) {
			const child = node.childNodes[offset];
			if (!child) {
				// The end of an element is where the first segment after it starts.
				const k = bisect(segs.length, (m) => {
					const n = segs[m].node;
					return !node.contains(n) && (node.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) > 0;
				});
				return k < segs.length ? Math.min(segs[k].start, len) : len;
			}
			at = child;
			delta = 0;
		}
		// The first segment at or after at, in document order. A descendant of
		// at follows it.
		const k = bisect(segs.length, (m) => {
			const n = segs[m].node;
			return n === at || (at.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) > 0;
		});
		let seg = segs[k];
		if (seg?.post) {
			// A point in a text node after a block break is in the text's own
			// segment, the next one.
			if (at.nodeType !== Node.TEXT_NODE) return seg.post[0] === node && seg.post[1] === offset ? seg.end : seg.start;
			seg = segs[k + 1];
		}
		return seg ? Math.min(seg.start + delta, len) : len;
	}

	#range(start: number, end: number): StaticRange {
		const [startContainer, startOffset] = this.#point(start, false);
		const [endContainer, endOffset] = this.#point(end, true);
		return new StaticRange({ startContainer, startOffset, endContainer, endOffset });
	}

	#setMarks(kind: "tokens" | "match" | "diag", next: Marks) {
		if (this.#inView) showMarks(this.#marks[kind], false);
		this.#marks[kind] = next;
		if (this.#inView) showMarks(next, true);
	}

	#setInView(on: boolean) {
		if (on === this.#inView) return;
		if (on && this.#lines.length > WINDOW_MIN_LINES) {
			const win = this.#measureWindow();
			this.#windowMeasured = true;
			if (win[0] !== this.#window[0] || win[1] !== this.#window[1]) {
				this.#window = win;
				this.#paintWindow();
				this.#linesStale = true;
			}
		}
		this.#inView = on;
		if (on) NeoCodearea.#near.add(this);
		else NeoCodearea.#near.delete(this);
		this.#listenScrollers(on);
		for (const marks of Object.values(this.#marks)) showMarks(marks, on);
		if (on && this.#linesStale) this.#scheduleLines();
	}

	// Scroll events don't leave a shadow root. Each shadow root around the
	// editor reports the scrolls inside it.
	#listenScrollers(on: boolean) {
		for (const r of this.#windowRoots) r.removeEventListener("scroll", NeoCodearea.#onScroll, true);
		this.#windowRoots = [];
		if (!on) return;
		for (let r = this.getRootNode(); r instanceof ShadowRoot; r = r.host.getRootNode()) {
			r.addEventListener("scroll", NeoCodearea.#onScroll, { capture: true, passive: true });
			this.#windowRoots.push(r);
		}
	}

	// #paintTokens tokenizes the whole text and paints the window.
	#paintTokens() {
		if (!registry || !this.isConnected) return;
		const text = this.#text;
		const name = this.getAttribute("language") ?? "";
		const tokens = codeTokens(TAG, name, languageNamed(name), text);
		for (let k = 1; k < tokens.length; k++) {
			if (tokens[k].start < tokens[k - 1].start) {
				tokens.sort((a, b) => a.start - b.start);
				break;
			}
		}
		const brackets: number[] = [];
		for (const t of tokens) {
			if (t.type === "bracket" && t.end - t.start === 1 && BRACKETS.has(text[t.start])) brackets.push(t.start);
		}
		const partners = brackets.map(() => -1);
		const open: number[] = [];
		for (let k = 0; k < brackets.length; k++) {
			const ch = text[brackets[k]];
			if (OPENERS.has(ch)) {
				open.push(k);
				continue;
			}
			const j = open.at(-1);
			if (j !== undefined && CLOSER[text[brackets[j]]] === ch) {
				open.pop();
				partners[k] = brackets[j];
				partners[j] = brackets[k];
			}
		}
		this.#tokens = this.#lines.length > WINDOW_MIN_LINES ? tokens : [];
		this.#brackets = brackets;
		this.#partners = partners;
		this.#spaces = Array.from(text.matchAll(/[\u00a0\u202f]/g), (m) => m.index);
		this.#paintWindow(tokens);
	}

	// #measureWindow returns the lines to paint: all lines up to
	// WINDOW_MIN_LINES, else those near the visible part.
	#measureWindow(): [number, number] {
		const last = this.#lines.length - 1;
		if (last < WINDOW_MIN_LINES) return [0, last];
		const box = this.getBoundingClientRect();
		const h = window.innerHeight;
		const top = Math.max(box.top, 0);
		const bottom = Math.min(box.bottom, h);
		const [lo, hi] = this.#window;
		const [a, b] = this.#linesIn(top - SLACK * h, bottom + SLACK * h);
		if (this.#windowMeasured && lo <= a && hi >= b && hi <= last) return this.#window;
		return this.#linesIn(top - MARGIN * h, bottom + MARGIN * h);
	}

	// #linesIn returns the first and last line that overlap the band between
	// the viewport coordinates top and bottom.
	#linesIn(top: number, bottom: number): [number, number] {
		const lines = this.#lines;
		this.#measure ??= document.createRange();
		const r = this.#measure;
		const lineTop = (k: number): number => {
			const [sn, so] = this.#point(lines[k], false);
			const [en, eo] = this.#point(lines[k] + 1, true);
			r.setStart(sn, so);
			r.setEnd(en, eo);
			return r.getBoundingClientRect().top;
		};
		// The last line that starts at or above top, and the last line that
		// starts above bottom. Line tops ascend.
		const first = Math.max(0, bisect(lines.length, (k) => lineTop(k) > top) - 1);
		return [first, Math.max(first, bisect(lines.length, (k) => lineTop(k) >= bottom) - 1)];
	}

	// #paintWindow paints the tokens, unmatched brackets and no-break spaces of
	// the window's lines.
	#paintWindow(tokens = this.#tokens) {
		if (!registry) return;
		const last = this.#lines.length - 1;
		if (last < WINDOW_MIN_LINES) {
			this.#window = [0, last];
			this.#windowMeasured = false;
		}
		const from = this.#lines[Math.min(this.#window[0], last)];
		const to = this.#window[1] < last ? this.#lines[this.#window[1] + 1] : Number.POSITIVE_INFINITY;
		// The first token that starts at from or later, and before it the
		// tokens that reach into the window.
		let k = bisect(tokens.length, (m) => tokens[m].start >= from);
		while (k > 0 && tokens[k - 1].end > from) k--;
		const marks: Marks = [];
		// A token whose node and offsets didn't change keeps its range, which
		// stays registered. An edit changes the ranges in its own text node
		// only. Re-registering all 10187 ranges of 1000 lines took 217 ms of a
		// 282 ms keystroke in Firefox 162. The tokens come in text order, which
		// visits each node's old marks in order.
		const old = this.#tokenMarks;
		const index = new Map<Node, Mark[]>();
		const kept = new Set<Mark>();
		let list: Mark[] = [];
		let listNode: Node | null = null;
		let i = 0;
		for (; k < tokens.length && tokens[k].start < to; k++) {
			const t = tokens[k];
			const h = highlight(t.type);
			const [sn, so] = this.#point(t.start, false);
			const [en, eo] = this.#point(t.end, true);
			if (sn !== listNode) {
				listNode = sn;
				list = old.get(sn) ?? [];
				i = 0;
			}
			while (i < list.length && list[i][1].startOffset < so) i++;
			const prev = list[i];
			const r = prev?.[1];
			let mark: Mark;
			if (r && prev[0] === h && r.startOffset === so && r.endContainer === en && r.endOffset === eo) {
				mark = prev;
				kept.add(prev);
				i++;
			} else {
				mark = [h, new StaticRange({ startContainer: sn, startOffset: so, endContainer: en, endOffset: eo })];
			}
			marks.push(mark);
			const at = index.get(sn);
			if (at) at.push(mark);
			else index.set(sn, [mark]);
		}
		this.#tokenMarks = index;
		const brackets = this.#brackets;
		for (let b = search(brackets, from); b < brackets.length && brackets[b] < to; b++) {
			if (this.#partners[b] < 0) marks.push([highlight("unmatched"), this.#range(brackets[b], brackets[b] + 1)]);
		}
		const spaces = this.#spaces;
		for (let s = search(spaces, from); s < spaces.length && spaces[s] < to; s++) {
			marks.push([highlight("space"), this.#range(spaces[s], spaces[s] + 1)]);
		}
		if (this.#inView) {
			for (const m of this.#marks.tokens) if (!kept.has(m)) m[0].delete(m[1]);
			for (const m of marks) if (!kept.has(m)) m[0].add(m[1]);
		}
		this.#marks.tokens = marks;
	}

	// #readMarks returns the spans of the <neo-code-mark> children. A mark
	// without end is empty.
	#readMarks(): Span[] {
		this.#marksRead = true;
		const spans: Span[] = [];
		for (const m of this.children) {
			if (m.localName !== MARK) continue;
			const start = whole(m.getAttribute("start"));
			const end = m.hasAttribute("end") ? whole(m.getAttribute("end")) : start;
			if (start >= 0 && end >= start) spans.push({ start, end });
			else warn(`<${MARK}> needs start and end as whole numbers, start <= end: ${m.outerHTML}`);
		}
		return spans;
	}

	#paintDiagnostics(spans: Span[]) {
		this.#diag = spans;
		const len = this.#text.length;
		const marks: Marks = [];
		for (const sp of spans) {
			let start = Math.min(sp.start, len);
			let end = Math.min(sp.end, len);
			// An empty span, as at an unexpected end, marks the character before.
			if (start === end) {
				if (start > 0) start--;
				else if (len > 0) end++;
				else continue;
			}
			marks.push([highlight("error"), this.#range(start, end)]);
		}
		if (marks.length > 0) this.#content.setAttribute("aria-invalid", "true");
		else this.#content.removeAttribute("aria-invalid");
		this.#syncRef("aria-describedby");
		if (registry) this.#setMarks("diag", marks);
	}

	// #selection returns the selection's range in the content, else null. A
	// selection in a shadow root is only readable through getComposedRanges.
	#selection(): StaticRange | null {
		const sel = document.getSelection();
		if (!sel || typeof sel.getComposedRanges !== "function") return null;
		let r: StaticRange | undefined;
		try {
			r = sel.getComposedRanges({ shadowRoots: [this.#textRoot] })[0];
		} catch {
			return null;
		}
		return r && this.#content.contains(r.startContainer) ? r : null;
	}

	// #caret returns the text offset of a collapsed selection in the content,
	// else null.
	#caret(): number | null {
		const r = this.#selection();
		return r?.collapsed ? this.#offset(r.startContainer, r.startOffset) : null;
	}

	// Firefox 162 doesn't delete a selection that spans text nodes and ends
	// after the placeholder "\n". Typing then changes nothing or inserts at the
	// selection's start. Its own Enter splits the text, and #apply writes 1
	// node per line. Ending the selection before the placeholder gives the
	// same text.
	#onBeforeInput = (e: InputEvent) => {
		if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
			this.#keepSelection();
			return;
		}
		if (e.isComposing || this.#full.length === this.#text.length) return;
		const r = this.#selection();
		if (!r || r.collapsed || (r.startContainer === r.endContainer && r.startContainer.nodeType === Node.TEXT_NODE))
			return;
		const tail = document.createRange();
		tail.setStart(r.endContainer, r.endOffset);
		tail.setEnd(this.#content, this.#content.childNodes.length);
		if (tail.toString() !== "") return;
		const [node, offset] = this.#point(this.#text.length, true);
		document.getSelection()?.setBaseAndExtent(r.startContainer, r.startOffset, node, offset);
	};

	// Keys act on keydown. execCommand in a beforeinput handler fires
	// beforeinput again in WebKit 26.5. WebKit sends the Enter that ends a
	// composition with keyCode 229 and isComposing false.
	#onKeyDown = (e: KeyboardEvent) => {
		const escaped = this.#escaped;
		if (e.key !== "Shift") this.#escaped = e.key === "Escape";
		if (e.isComposing || e.keyCode === 229 || e.altKey) return;
		const mod = e.ctrlKey || e.metaKey;
		let done = false;
		if (e.key === "F8" && !mod) done = this.#gotoMark(e.shiftKey ? -1 : 1);
		else if (!this.#content.isContentEditable) return;
		else if (e.key === "Tab" && !mod && !escaped && this.getAttribute("tab") === "indent") done = this.#tab(e.shiftKey);
		else if (e.shiftKey) return;
		else if (e.key === "Enter" && !mod) done = this.#newline();
		else if (e.key === "Backspace" && !mod) done = this.#unindent();
		else if (mod && (e.key === "]" || e.key === "[")) done = this.#indentLines(e.key === "]" ? 1 : -1);
		if (done) e.preventDefault();
	};

	// #edit replaces the text from start to end with text in 1 undo step.
	#edit(start: number, end: number, text: string): boolean {
		this.#select(start, end);
		return document.execCommand(text ? "insertText" : "delete", false, text);
	}

	#select(start: number, end = start) {
		const [sn, so] = this.#point(start, false);
		const [en, eo] = end > start ? this.#point(end, true) : [sn, so];
		document.getSelection()?.setBaseAndExtent(sn, so, en, eo);
	}

	// #span returns the text offsets of the selection in the content.
	#span(): [number, number] | null {
		const r = this.#selection();
		return r && [this.#offset(r.startContainer, r.startOffset), this.#offset(r.endContainer, r.endOffset)];
	}

	// #indentUnit returns the indent step: the indent attribute's, else a tab
	// when more lines of the text start with one than with a space, else the
	// most common rise in space indent from a line to the next, else 2 spaces.
	#indentUnit(): string {
		const set = this.getAttribute("indent");
		const spaces = whole(set);
		if (set === "tab") return "\t";
		if (spaces >= 1 && spaces <= 8) return " ".repeat(spaces);
		if (this.#unit) return this.#unit;
		let tabs = 0;
		let spaced = 0;
		let prev = 0;
		const rises = new Map<number, number>();
		for (const [, ws] of this.#text.matchAll(/^([ \t]*)\S/gm)) {
			if (ws[0] === "\t") tabs++;
			else if (ws) spaced++;
			const rise = ws.length - prev;
			prev = ws.length;
			if (ws[0] !== "\t" && rise > 0 && rise <= 8) rises.set(rise, (rises.get(rise) ?? 0) + 1);
		}
		let unit = 2;
		let count = 0;
		for (const [rise, n] of rises) {
			if (n > count || (n === count && rise < unit)) [unit, count] = [rise, n];
		}
		this.#unit = tabs > spaced ? "\t" : " ".repeat(unit);
		return this.#unit;
	}

	// #newline breaks the line at the selection. The new line takes the
	// indent of the line before, 1 step more after an opening bracket. Between
	// a bracket pair, the closing bracket moves to a line of its own.
	#newline(): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start] = span;
		let [, end] = span;
		const text = this.#text;
		const from = text.lastIndexOf("\n", start - 1) + 1;
		const head = text.slice(from, start);
		const indent = /^[ \t]*/.exec(head)?.[0] ?? "";
		const close = text.indexOf("\n", end);
		const tail = text.slice(end, close < 0 ? text.length : close);
		let insert = `\n${indent}`;
		let caret = -1;
		const b = this.#bracketIndex(from + head.trimEnd().length - 1);
		if (b >= 0 && OPENERS.has(text[this.#brackets[b]])) {
			insert += this.#indentUnit();
			const after = end + tail.length - tail.trimStart().length;
			if (this.#partners[b] === after) {
				caret = start + insert.length;
				insert += `\n${indent}`;
				end = after;
			}
		}
		if (!this.#edit(start, end, insert)) return false;
		if (caret >= 0) this.#select(caret);
		return true;
	}

	// #unindent deletes the spaces before a caret in a line's indent back to
	// the previous multiple of the step. A single space is the browser's.
	#unindent(): boolean {
		const span = this.#span();
		if (!span || span[0] !== span[1]) return false;
		const [at] = span;
		const col = at - this.#text.lastIndexOf("\n", at - 1) - 1;
		const step = this.#indentUnit().length;
		const cut = ((col - 1) % step) + 1;
		if (col === 0 || !/^ *$/.test(this.#text.slice(at - col, at)) || cut < 2) return false;
		return this.#edit(at - cut, at, "");
	}

	// #tab indents for tab="indent". At a caret, it inserts a tab or the
	// spaces to the next multiple of the step. A selection, or out, indents or
	// outdents the lines.
	#tab(out: boolean): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		if (out || start !== end) return this.#indentLines(out ? -1 : 1);
		const unit = this.#indentUnit();
		const col = start - this.#text.lastIndexOf("\n", start - 1) - 1;
		return this.#edit(start, start, unit === "\t" ? unit : " ".repeat(unit.length - (col % unit.length)));
	}

	// #bracketIndex returns the index in #brackets of the bracket at offset
	// i, else -1.
	#bracketIndex(i: number): number {
		const b = search(this.#brackets, i);
		return this.#brackets[b] === i ? b : -1;
	}

	// #indentLines indents the lines of the selection by 1 step, or outdents
	// them with dir -1. The selection keeps its text.
	#indentLines(dir: number): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		const text = this.#text;
		const lines = this.#lines;
		const lineOf = (i: number) => bisect(lines.length, (k) => lines[k] > i) - 1;
		const first = lineOf(start);
		let last = lineOf(end);
		if (last > first && lines[last] === end) last--;
		const from = lines[first];
		const to = last + 1 < lines.length ? lines[last + 1] - 1 : text.length;
		const unit = this.#indentUnit();
		// A tab is 4 columns wide, as the tab-size in the shadow sheet.
		const step = unit === "\t" ? 4 : unit.length;
		const shifts: number[] = [];
		const next = text
			.slice(from, to)
			.split("\n")
			.map((line) => {
				const cut = line[0] === "\t" ? 1 : Math.min(step, /^ */.exec(line)?.[0].length ?? 0);
				// A multi-line indent leaves blank lines alone.
				const shift = dir < 0 ? -cut : first === last || line.trim() ? unit.length : 0;
				shifts.push(shift);
				return shift > 0 ? unit + line : line.slice(-shift);
			})
			.join("\n");
		if (next === text.slice(from, to)) return true;
		// An offset moves with the indent of its line, and never before the
		// line's start.
		const moved = (i: number) => {
			const k = lineOf(i);
			let at = lines[k];
			for (let j = first; j < Math.min(k, last + 1); j++) at += shifts[j - first];
			return k > last ? at + i - lines[k] : at + Math.max(0, i - lines[k] + shifts[k - first]);
		};
		if (!this.#edit(from, to, next)) return false;
		this.#select(moved(start), moved(end));
		return true;
	}

	// #gotoMark moves the caret to the next mark, or the previous one with dir
	// -1, around the end. Without a caret, as in a read-only field, it selects
	// the mark's text.
	#gotoMark(dir: number): boolean {
		const len = this.#text.length;
		const starts = [...new Set(this.#diag.map((s) => Math.min(s.start, len)))].sort((a, b) => a - b);
		if (starts.length === 0) return false;
		const at = this.#span()?.[0] ?? (dir > 0 ? -1 : len + 1);
		const next =
			dir > 0
				? (starts.find((s) => s > at) ?? starts[0])
				: ([...starts].reverse().find((s) => s < at) ?? (starts.at(-1) as number));
		if (this.#content.isContentEditable) {
			this.#select(next);
		} else {
			// An empty mark selects the character it underlines.
			let start = next;
			let end = Math.min(this.#diag.find((s) => Math.min(s.start, len) === next)?.end ?? next, len);
			if (end === start && start > 0) start--;
			else if (end === start) end = Math.min(1, len);
			this.#select(start, end);
		}
		this.#reveal(next);
		return true;
	}

	// #reveal scrolls the character at offset i into view. A selection a
	// script sets scrolls nothing in Chrome 159 and WebKit 26.5. A marker over
	// the character, outside the editable element, scrolls every scroller
	// around it.
	#reveal(i: number) {
		const len = this.#text.length;
		const a = Math.max(0, Math.min(i, len - 1));
		this.#measure ??= document.createRange();
		const r = this.#measure;
		const [sn, so] = this.#point(a, false);
		const [en, eo] = this.#point(Math.min(a + 1, len), true);
		r.setStart(sn, so);
		r.setEnd(en, eo);
		const box = r.getBoundingClientRect();
		const frame = this.#gutter.parentElement as HTMLElement;
		const f = frame.getBoundingClientRect();
		// Whole pixels, as scrollTop: a fraction left out cuts off the line's
		// bottom in WebKit 26.5.
		const top = Math.floor(box.top - f.top);
		const marker = document.createElement("div");
		marker.style.cssText = `position:absolute;left:${box.left - f.left}px;top:${top}px;width:1px;height:${Math.max(1, Math.ceil(box.bottom - f.top) - top)}px`;
		frame.append(marker);
		marker.scrollIntoView({ block: "nearest", inline: "nearest" });
		marker.remove();
	}

	// Firefox 162 removes the selection when an undo step refers to text nodes
	// that #apply replaced. The step changes nothing, and typing then goes
	// nowhere until a click. The task runs after the undo.
	#keepSelection() {
		const r = this.#selection();
		if (!r) return;
		const start = this.#offset(r.startContainer, r.startOffset);
		const end = this.#offset(r.endContainer, r.endOffset);
		setTimeout(() => {
			const sel = document.getSelection();
			if (!sel || sel.rangeCount > 0 || this.#textRoot.activeElement !== this.#content) return;
			const len = this.#text.length;
			const [sn, so] = this.#point(Math.min(start, len), false);
			const [en, eo] = end > start ? this.#point(Math.min(end, len), true) : [sn, so];
			sel.setBaseAndExtent(sn, so, en, eo);
		});
	}

	#onSelection = () => {
		const marks: Marks = [];
		const i = registry ? this.#caret() : null;
		if (i !== null) {
			// The matched bracket before the caret, else the one after it.
			const matched = (o: number) => {
				const b = this.#bracketIndex(o);
				return b >= 0 && this.#partners[b] >= 0 ? b : -1;
			};
			const k = matched(i - 1) >= 0 ? matched(i - 1) : matched(i);
			if (k >= 0) {
				const at = this.#brackets[k];
				const p = this.#partners[k];
				marks.push([highlight("match"), this.#range(at, at + 1)], [highlight("match"), this.#range(p, p + 1)]);
			}
		}
		this.#setMarks("match", marks);
	};

	#syncEditable() {
		const readonly = boolAttr(this, "readonly", false);
		if (readonly || this.#disabled) this.#content.removeAttribute("contenteditable");
		else this.#content.setAttribute("contenteditable", "plaintext-only");
		if (readonly) this.#content.setAttribute("aria-readonly", "true");
		else this.#content.removeAttribute("aria-readonly");
		if (this.#disabled) {
			this.#content.setAttribute("aria-disabled", "true");
			// tabindex -1 would still take focus from a click.
			this.#content.removeAttribute("tabindex");
			// The blur commits a pending edit.
			if (this.#textRoot.activeElement === this.#content) this.#content.blur();
		} else {
			this.#content.removeAttribute("aria-disabled");
			this.#content.tabIndex = 0;
		}
	}

	#syncAria() {
		const label = this.getAttribute("aria-label");
		if (label === null) this.#content.removeAttribute("aria-label");
		else this.#content.setAttribute("aria-label", label);
		this.#syncRef("aria-labelledby");
		this.#syncRef("aria-describedby");
	}

	// While marks show, their text also describes the text box.
	#syncRef(name: "aria-labelledby" | "aria-describedby") {
		const root = this.getRootNode() as Document | ShadowRoot;
		const ids = this.getAttribute(name)?.split(/\s+/).filter(Boolean) ?? [];
		const targets: Element[] = ids.map((id) => root.getElementById?.(id)).filter((el): el is HTMLElement => !!el);
		if (name === "aria-describedby" && this.#diag.length > 0) {
			for (const m of this.children) if (m.localName === MARK) targets.push(m);
		}
		setAriaRef(this.#content, name, targets);
	}

	#syncLineObserver() {
		if (this.isConnected && boolAttr(this, "line-numbers", true)) {
			// The text may have changed while the gutter was off or detached.
			this.#linesBox = "";
			NeoCodearea.#lineObserver.observe(this.#content);
		} else {
			NeoCodearea.#lineObserver.unobserve(this.#content);
		}
	}

	// With wrap="off", the line numbers cover the start of the scrolled text.
	// The padding is their width and the gap after them, which keeps the caret
	// clear of them. Without it, Firefox stops scrolling back with the caret
	// under them.
	#syncScrollPadding() {
		const on = this.getAttribute("wrap") === "off" && boolAttr(this, "line-numbers", true);
		if (!on && !this.#hostStyle) return;
		this.#hostStyle ??= attachHostStyle(this.#root);
		if (on) {
			const width = `calc(var(--neo-code-padding-inline) * 2 + ${this.#digits}ch)`;
			this.#hostStyle.setProperty("scroll-padding-inline-start", width);
		} else {
			this.#hostStyle.removeProperty("scroll-padding-inline-start");
		}
	}

	#scheduleLines() {
		this.#linesStale = true;
		if (this.#lines.length > WINDOW_MIN_LINES) this.#windowStale = true;
		if (this.isConnected && this.#inView) NeoCodearea.#schedule(this);
	}

	// #measureLines returns the top of the number of each line from lo to hi
	// in the gutter: the first row of the line, which differs from a multiple
	// of the line height once a line wraps. The number is centered on the
	// line's first character, or on its line break when it is empty.
	#measureLines([lo, hi]: [number, number]): number[] {
		const box = this.#content.getBoundingClientRect();
		this.#linesBox = `${box.width}x${box.height}`;
		const cs = getComputedStyle(this.#content);
		const pad = parseFloat(cs.paddingTop) || 0;
		if (this.#lines.length === 1) return [pad];
		const lh = parseFloat(cs.lineHeight) || 0;
		const base = box.top;
		this.#measure ??= document.createRange();
		const r = this.#measure;
		// rowTop returns the top of the row around the character at s, from the
		// character's rect, else null.
		const rowTop = (s: number): number | null => {
			if (s >= this.#full.length) return null;
			const [sn, so] = this.#point(s, false);
			const [en, eo] = this.#point(s + 1, true);
			r.setStart(sn, so);
			r.setEnd(en, eo);
			const b = r.getBoundingClientRect();
			return b.height > 0 ? b.top - base + b.height / 2 - lh / 2 : null;
		};
		// Chrome centers a character's rect 0.5 px above the middle of its row.
		// Line 1 starts at the padding, and its measured offset corrects the rest.
		// A taller character, such as an emoji, moves its rect further.
		const first = rowTop(0);
		const bias = first !== null && Math.abs(first - pad) < 1 ? first - pad : 0;
		const tops: number[] = [];
		for (let k = lo; k <= hi; k++) {
			const top = k === 0 ? pad : rowTop(this.#lines[k]);
			if (top === null) tops.push((tops.at(-1) ?? pad + (k - 1) * lh) + lh);
			else tops.push(k === 0 ? top : top - bias);
		}
		return tops;
	}

	// #renderLines numbers the lines from lo on, each at its top.
	#renderLines(lo: number, tops: number[]) {
		const g = this.#gutter;
		while (g.children.length > tops.length) g.lastElementChild?.remove();
		for (let i = g.children.length; i < tops.length; i++) g.append(document.createElement("div"));
		for (let i = 0; i < tops.length; i++) {
			const n = g.children[i] as HTMLElement;
			const label = String(lo + i + 1);
			if (n.textContent !== label) n.textContent = label;
			n.style.top = `${tops[i]}px`;
		}
	}
}

if (!customElements.get(TAG)) {
	customElements.define(TAG, NeoCodearea);
}
