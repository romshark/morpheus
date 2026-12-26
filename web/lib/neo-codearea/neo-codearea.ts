// The text lives in a contenteditable="plaintext-only" element in a shadow
// root, out of a morph's reach. The browser does the editing, with its own
// caret, IME, clipboard and undo. Highlights are ranges in CSS.highlights, and
// grammars come in through NeoCodearea.defineLanguage.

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

// A Seg with pre and post is a line break that exists only as a block
// boundary, as when Firefox 162 wraps an insertParagraph line in a <div>.
// pre and post are the DOM points on either side of it.
interface Seg extends TextSeg {
	pre?: [Node, number];
	post?: [Node, number];
}

// Not SPAN, because WebKit 26.5 wraps a tab typed after a line break in one.
const isBlock = (n: Node | null): n is Element =>
	n?.nodeType === Node.ELEMENT_NODE && n.nodeName !== "BR" && n.nodeName !== "SPAN";

type Marks = Mark[];

const TAG = "neo-codearea";
const MARK = "neo-code-mark";
const CHANGE_DELAY_MS = 200;

// The gutter is at least 2 digits wide, like the stand-in before upgrade.
// With 1, text of 10 to 99 lines shifts by 1ch at upgrade and again when the
// 10th line is typed.
const MIN_DIGITS = 2;

// whole returns the whole number in v, else -1.
const whole = (v: string | null): number => (v !== null && /^\s*\d+\s*$/.test(v) ? Number(v) : -1);

const CLOSER: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const OPENERS = new Set(Object.keys(CLOSER));
const BRACKETS = new Set([...OPENERS, ...Object.values(CLOSER)]);
const QUOTES = "\"'`";
// A typed opener gets its closer only before one of these, as in VSCode.
const CLOSE_BEFORE = /^(?:[\s;:.,=}\])>]|$)/;

// AutoPair is a closer the editor typed for the opener at open. tail is the
// closer's distance from the end of the text, which edits inside the pair
// don't change.
interface AutoPair {
	open: number;
	tail: number;
	close: string;
}

// inQuotes reports whether a quote opened in head, the line up to the caret,
// is still open there. An apostrophe after a letter opens none.
function inQuotes(head: string): boolean {
	let open = "";
	for (let i = 0; i < head.length; i++) {
		const ch = head[i];
		if (ch === "\\") i++;
		else if (open) open = ch === open ? "" : open;
		else if (QUOTES.includes(ch) && !(ch === "'" && /\p{L}/u.test(head[i - 1] ?? ""))) open = ch;
	}
	return open !== "";
}

// Past WINDOW_MIN_LINES, only lines near the viewport get ranges and numbers.
// With every range of 20000 lines of JavaScript registered, a keystroke took
// 297 ms in Chrome 159, against 45 ms with the window. The window reaches
// MARGIN viewport heights past the visible part and moves when the visible
// part comes within SLACK of its edge.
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

// search returns the index of the first value >= v in the sorted a, else
// a.length.
const search = (a: number[], v: number): number => bisect(a.length, (i) => a[i] >= v);

const SHEET = new CSSStyleSheet();
SHEET.replaceSync(css + TOKEN_CSS);

const warn = (msg: string) => warnTag(TAG, msg);

// mapSpans moves spans from `from` onto the same characters in `to`.
// It takes the difference as 1 edit between a common prefix and suffix,
// and drops the spans that overlap it.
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

	// defineLanguage registers language as name for every <neo-codearea> and
	// <neo-textdiff>, including those already on the page.
	static defineLanguage(name: string, language: CodeLanguage): void {
		defineLanguage(TAG, name, language);
	}

	// Error marks are unslotted <neo-code-mark> children. Like a new value,
	// they apply only while no edit is pending.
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
			// The content sits in the box's shadow root, inside the editor's.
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

	// All editors share 1 frame that reads every rect before writing any gutter.
	// Interleaved, each read forces a layout, 210 ms for 1000 editors in Chrome 159.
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

	// Editors near the viewport. A scroll moves the window of each long one.
	static #near = new Set<NeoCodearea>();

	static #onScroll = () => {
		for (const ed of NeoCodearea.#near) {
			if (ed.#lines.length <= WINDOW_MIN_LINES) continue;
			ed.#windowStale = true;
			NeoCodearea.#schedule(ed);
		}
	};

	// While printing, every editor paints and numbers all its lines.
	static #printing = false;
	static #printed: NeoCodearea[] = [];

	// Printing doesn't wait for a frame, which leaves the layout to this listener.
	// The beforeprint listener of near-view, added when it was imported, has
	// already put every editor in view.
	static #onBeforePrint = () => {
		NeoCodearea.#printing = true;
		NeoCodearea.#printed = [...NeoCodearea.#near];
		for (const ed of NeoCodearea.#printed) if (ed.#lines.length > WINDOW_MIN_LINES) ed.#windowStale = true;
		NeoCodearea.#layoutLines(NeoCodearea.#printed);
	};

	// By now near-view has taken the editors far from view out of it. A long one
	// returns to its unmeasured window, without the numbers of all its lines.
	static #onAfterPrint = () => {
		NeoCodearea.#printing = false;
		for (const ed of NeoCodearea.#printed) {
			ed.#windowMeasured = false;
			if (ed.#inView) {
				ed.#scheduleLines();
			} else if (ed.#lines.length > WINDOW_MIN_LINES) {
				ed.#window = [0, WINDOW_MIN_LINES];
				ed.#paintWindow();
				ed.#gutter.replaceChildren();
				ed.#linesStale = true;
			}
		}
		NeoCodearea.#printed = [];
	};

	static {
		document.addEventListener("scroll", NeoCodearea.#onScroll, { capture: true, passive: true });
		window.addEventListener("resize", NeoCodearea.#onScroll, { passive: true });
		window.addEventListener("beforeprint", NeoCodearea.#onBeforePrint);
		window.addEventListener("afterprint", NeoCodearea.#onAfterPrint);
	}

	#internals: ElementInternals;
	#root: ShadowRoot;
	#textRoot: ShadowRoot;
	#gutter: HTMLElement;
	#content: HTMLElement;
	// The content's text nodes, <br>s and block breaks, in order.
	#segs: Seg[] = [];
	// #full is #text plus the trailing "\n" the browser keeps for an empty last line.
	#text = "";
	#full = "";
	// #serverText is the last value applied or committed, the text the page's
	// marks refer to.
	#serverText = "";
	// #default is the last value the page set, for a form reset.
	// The value attribute won't do, because a commit overwrites it.
	#default = "";
	#disabled = false;
	#pending = false;
	#timer = 0;
	#reflecting = false;
	#marks: Record<"tokens" | "match" | "diag", Marks> = { tokens: [], match: [], diag: [] };
	// #marks.tokens by start node, in text order.
	#tokenMarks = new Map<Node, Mark[]>();
	#diag: Span[] = [];
	// All tokens by start, kept past WINDOW_MIN_LINES for the window to move over.
	#tokens: CodeToken[] = [];
	// Bracket offsets, ascending, and each one's partner offset or -1.
	#brackets: number[] = [];
	#partners: number[] = [];
	#spaces: number[] = [];
	// The start offset of each line.
	#lines: number[] = [0];
	#editing = false;
	// First and last line with ranges and numbers. Until measured, a long
	// text's window starts at its top.
	#window: [number, number] = [0, WINDOW_MIN_LINES];
	#windowStale = false;
	#windowMeasured = false;
	#windowRoots: ShadowRoot[] = [];
	#measure: Range | null = null;
	// The content's border box at the last #measureLines, "" when unknown.
	#linesBox = "";
	#linesStale = true;
	// Editors far from view register no ranges and measure no lines.
	// Registering the ranges of all 1000 editors takes a 545 ms frame in WebKit 26.5.
	#inView = false;
	#onNear = (near: boolean) => this.#setInView(near);
	#marksRead = false;
	#digits = MIN_DIGITS;
	// The indent step, detected once per value the page sets. Detected after
	// every edit, 1 indent could turn a step of 2 into 4.
	#unit = "";
	// The last key was Escape. The next Tab moves focus even with
	// tab="indent", the way out for keyboard users.
	#escaped = false;
	// The auto-closed pairs around the caret, innermost last.
	#pairs: AutoPair[] = [];
	// Attached only for wrap="off", to avoid a sheet per editor on pages with hundreds.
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
		// Else mobile keyboards capitalize line starts and correct identifiers.
		this.#content.setAttribute("autocapitalize", "off");
		this.#content.setAttribute("autocorrect", "off");
		this.#content.tabIndex = 0;
		this.#content.textContent = "\n";
		this.#read();
		// The content gets a shadow root of its own. Under any other parent,
		// Chrome 159 and WebKit 26.5 turn an inserted "\n" into a <div>, and
		// WebKit writes the last space of a blank line as &nbsp;.
		const box = document.createElement("div");
		box.setAttribute("data-neo-codearea-text", "");
		box.setAttribute("exportparts", "content");
		this.#textRoot = box.attachShadow({ mode: "open", delegatesFocus: true });
		this.#textRoot.adoptedStyleSheets = [SHEET];
		this.#textRoot.append(this.#content);
		// The grid goes on a frame because the page owns the host's display.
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
		// The observer only reports changes, and an upgrade finds the marks
		// already parsed.
		this.#paintDiagnostics(this.#marksRead ? this.#diag : this.#readMarks());
		this.#syncLineObserver();
		observeNear(this, this.#onNear);
		checkLanguage(TAG, "NeoCodearea", this.getAttribute("language"));
	}

	// Lets moveBefore keep the element connected, without a teardown.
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
				// A removed value is no command, and a pending edit wins over the page.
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
				// CSS applies wrap="off". The line tops move with it.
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
		this.#pairs = [];
		// 1 text node per line. With 1 node for the whole text, a keystroke in
		// 1000 lines of JavaScript took 12.2 s in Firefox 162.
		// The last node ends in the "\n" placeholder the browser adds for an
		// empty last line. Without it, Enter at the end inserts 2 line breaks.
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
		if (this.#editing) return;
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
		// Map the page's marks onto the committed text. They stay right until
		// the page answers, even when the answer leaves them unchanged and the
		// observer never fires.
		this.#paintDiagnostics(mapSpans(this.#readMarks(), this.#serverText, text));
		this.#serverText = text;
		this.dispatchEvent(new CustomEvent(`${TAG}-change`, { bubbles: true, detail: { value: text } }));
	};

	#onFocus = () => {
		document.addEventListener("selectionchange", this.#onSelection);
	};

	#onBlur = () => {
		this.#escaped = false;
		this.#pairs = [];
		document.removeEventListener("selectionchange", this.#onSelection);
		this.#setMarks("match", []);
		this.#commit();
	};

	// #read rebuilds the text and segments from the content.
	// Browsers split text across nodes and write line breaks as "\n", <br> or a block.
	// A trailing line break shows no line of its own, which is why #text drops it.
	#read() {
		const segs: Seg[] = [];
		let full = "";
		const walk = (parent: Node) => {
			let i = 0;
			let prev: Node | null = null;
			for (let n = parent.firstChild; n; prev = n, n = n.nextSibling, i++) {
				// As rendered, a block and the node after it each start a line.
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
		// Sized here, not in #renderLines,
		// where the resize would loop the ResizeObserver.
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
		// The first segment at or after `at` in document order,
		// where descendants count as after.
		const k = bisect(segs.length, (m) => {
			const n = segs[m].node;
			return n === at || (at.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) > 0;
		});
		let seg = segs[k];
		if (seg?.post) {
			// A point in the text node after a block break belongs to the next segment,
			// the text's own.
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

	// Scroll events don't leave a shadow root. Listen on every one around the editor.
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
		const tokens = codeTokens(TAG, this, name, languageNamed(name), text);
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

	// #measureWindow returns the lines to paint, all of them up to
	// WINDOW_MIN_LINES or while printing, and otherwise those near the visible part.
	#measureWindow(): [number, number] {
		const last = this.#lines.length - 1;
		if (last < WINDOW_MIN_LINES || NeoCodearea.#printing) return [0, last];
		const box = this.getBoundingClientRect();
		const h = window.innerHeight;
		const top = Math.max(box.top, 0);
		const bottom = Math.min(box.bottom, h);
		const [lo, hi] = this.#window;
		const [a, b] = this.#linesIn(top - SLACK * h, bottom + SLACK * h);
		if (this.#windowMeasured && lo <= a && hi >= b && hi <= last) return this.#window;
		return this.#linesIn(top - MARGIN * h, bottom + MARGIN * h);
	}

	// #linesIn returns the first and last line overlapping the viewport band
	// from top to bottom.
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
		// The last line starting at or above top, and the last starting above bottom.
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
		// The first token at or after from, backed up over tokens that reach
		// into the window.
		let k = bisect(tokens.length, (m) => tokens[m].start >= from);
		while (k > 0 && tokens[k - 1].end > from) k--;
		const marks: Marks = [];
		// A token with the same node and offsets keeps its registered range,
		// because an edit only changes the ranges in its own text node.
		// Re-registering all ranges of 1000 lines took 217 ms of a 282 ms
		// keystroke in Firefox 162. Tokens arrive in text order, which walks
		// each node's old marks in order.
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

	// #readMarks returns the spans of the <neo-code-mark> children.
	// A mark without end is empty.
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

	// #selection returns the selection's range in the content, else null.
	// Inside a shadow root, only getComposedRanges can read it.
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

	// Firefox 162 won't delete a selection that spans text nodes and ends
	// after the placeholder "\n". Typing then does nothing or inserts at the start.
	// Ending the selection before the placeholder deletes the same text.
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

	// Keys act on keydown, because execCommand inside beforeinput fires
	// beforeinput again in WebKit 26.5. WebKit also sends the Enter that ends
	// a composition with keyCode 229 and isComposing false.
	#onKeyDown = (e: KeyboardEvent) => {
		const escaped = this.#escaped;
		if (e.key !== "Shift") this.#escaped = e.key === "Escape";
		if (e.isComposing || e.keyCode === 229) return;
		// selectionchange coalesces and can miss a caret that left a pair and came back.
		this.#prunePairs();
		// Some layouts type brackets with Alt, or with AltGr, which sets ctrlKey on Windows.
		const typed = e.key.length === 1 && !e.metaKey && (!e.ctrlKey || e.getModifierState("AltGraph"));
		if (typed && this.#content.isContentEditable && this.#typePair(e.key)) {
			e.preventDefault();
			return;
		}
		const mod = e.ctrlKey || e.metaKey;
		// Alt also types characters on macOS and, with Ctrl, as AltGr on Windows.
		if (e.altKey) {
			if (mod || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || !this.#content.isContentEditable) return;
			const dir = e.key === "ArrowUp" ? -1 : 1;
			if (e.shiftKey ? this.#copyLines(dir) : this.#moveLines(dir)) e.preventDefault();
			return;
		}
		let done = false;
		if (e.key === "F8" && !mod) done = this.#gotoMark(e.shiftKey ? -1 : 1);
		else if (!this.#content.isContentEditable) return;
		else if (e.key === "Tab" && !mod && !escaped && this.getAttribute("tab") === "indent") done = this.#tab(e.shiftKey);
		else if (e.shiftKey) return;
		else if (e.key === "Enter" && !mod) done = this.#newline();
		else if (e.key === "Backspace" && !mod) done = this.#deletePair() || this.#unindent();
		else if (mod && (e.key === "]" || e.key === "[")) done = this.#indentLines(e.key === "]" ? 1 : -1);
		if (done) e.preventDefault();
	};

	// #edit replaces the text from start to end with text in 1 undo step.
	// Chrome 159 fires about 2 input events per line break it inserts, and
	// each would retokenize the text. They're handled as 1.
	#edit(start: number, end: number, text: string): boolean {
		this.#select(start, end);
		this.#editing = true;
		let done = false;
		try {
			done = document.execCommand(text ? "insertText" : "delete", false, text);
		} finally {
			this.#editing = false;
		}
		if (done) this.#onInput();
		return done;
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

	// #indentUnit returns the indent step. That's the indent attribute if set,
	// else a tab if more lines start with tabs than spaces, else the most
	// common rise in space indent between lines, else 2 spaces.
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

	// #newline breaks the line at the selection and keeps its indent, 1 step
	// more after an opening bracket. Between a bracket pair, the closing one
	// gets its own line.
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

	// #typePair handles a typed bracket or quote. It wraps a selection, steps
	// over a closer the editor typed, or types the closer along with an opener.
	#typePair(ch: string): boolean {
		const quote = QUOTES.includes(ch);
		if (!quote && !BRACKETS.has(ch)) return false;
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		const text = this.#text;
		const pair = this.#pairs.at(-1);
		if (start === end && pair?.close === ch && text.length - pair.tail === start) {
			this.#pairs.pop();
			this.#select(start + 1);
			return true;
		}
		const close = quote ? ch : CLOSER[ch];
		if (!close) return false;
		if (start < end) {
			const inner = text.slice(start, end);
			// Typing over a selected quote replaces it.
			if (!inner.trim() || (inner.length === 1 && QUOTES.includes(inner))) return false;
			if (!this.#edit(start, end, ch + inner + close)) return false;
			this.#select(start + 1, end + 1);
			return true;
		}
		if (!CLOSE_BEFORE.test(text.slice(end, end + 1))) return false;
		if (quote) {
			const language = languageNamed(this.getAttribute("language") ?? "");
			if (!language || !(language.quotes ?? QUOTES).includes(ch)) return false;
			const head = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
			if (/[\p{L}\p{N}_"'`\\]$/u.test(head) || inQuotes(head)) return false;
		}
		if (!this.#edit(start, start, ch + close)) return false;
		this.#pairs.push({ open: start, tail: text.length - start + 1, close });
		this.#select(start + 1);
		return true;
	}

	// #deletePair deletes both halves of an empty auto-closed pair.
	#deletePair(): boolean {
		const span = this.#span();
		if (!span || span[0] !== span[1]) return false;
		const pair = this.#pairs.at(-1);
		const at = span[0];
		if (!pair || pair.open !== at - 1 || this.#text.length - pair.tail !== at) return false;
		return this.#edit(at - 1, at + 1, "");
	}

	// #prunePairs drops the pairs the selection has left or an edit has broken.
	#prunePairs() {
		if (this.#pairs.length === 0) return;
		const span = this.#span();
		const text = this.#text;
		this.#pairs = this.#pairs.filter(({ open, tail, close }) => {
			const at = text.length - tail;
			return span && open < span[0] && span[1] <= at && text[at] === close;
		});
	}

	// #unindent deletes indent spaces before the caret back to the previous step.
	// A single space is left to the browser.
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

	// #tab handles Tab for tab="indent". At a caret it inserts a tab or spaces
	// to the next step. Over a selection it indents the lines, and out outdents them.
	#tab(out: boolean): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		if (out || start !== end) return this.#indentLines(out ? -1 : 1);
		const unit = this.#indentUnit();
		const col = start - this.#text.lastIndexOf("\n", start - 1) - 1;
		return this.#edit(start, start, unit === "\t" ? unit : " ".repeat(unit.length - (col % unit.length)));
	}

	// #bracketIndex returns the index in #brackets of the bracket at offset i, else -1.
	#bracketIndex(i: number): number {
		const b = search(this.#brackets, i);
		return this.#brackets[b] === i ? b : -1;
	}

	// #indentLines indents the selected lines by 1 step, or outdents them with
	// dir -1, and keeps the same text selected.
	#indentLines(dir: number): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		const text = this.#text;
		const lines = this.#lines;
		const [first, last] = this.#selectedLines(start, end);
		const from = lines[first];
		const to = this.#lineEnd(last);
		const unit = this.#indentUnit();
		// 4 is the tab-size in the shadow sheet.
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
		// An offset moves with its line's indent, but never before the line's start.
		const moved = (i: number) => {
			const k = this.#lineOf(i);
			let at = lines[k];
			for (let j = first; j < Math.min(k, last + 1); j++) at += shifts[j - first];
			return k > last ? at + i - lines[k] : at + Math.max(0, i - lines[k] + shifts[k - first]);
		};
		if (!this.#edit(from, to, next)) return false;
		this.#select(moved(start), moved(end));
		return true;
	}

	// #moveLines swaps the selected lines with the line above, or below with
	// dir 1, and keeps the same text selected. At the first or last line it
	// does nothing, but still takes the key.
	#moveLines(dir: number): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		const [first, last] = this.#selectedLines(start, end);
		const other = dir < 0 ? first - 1 : last + 1;
		if (other < 0 || other >= this.#lines.length) return true;
		const block = this.#text.slice(this.#lines[first], this.#lineEnd(last));
		const line = this.#text.slice(this.#lines[other], this.#lineEnd(other));
		const from = this.#lines[Math.min(first, other)];
		const to = this.#lineEnd(Math.max(last, other));
		if (!this.#edit(from, to, dir < 0 ? `${block}\n${line}` : `${line}\n${block}`)) return false;
		// A selection that ended at the start of the last line now ends past the text.
		const shift = dir * (line.length + 1);
		this.#select(start + shift, Math.min(end + shift, this.#text.length));
		return true;
	}

	// #copyLines inserts a copy of the selected lines below them, or above with
	// dir -1, and selects the same text in the copy.
	#copyLines(dir: number): boolean {
		const span = this.#span();
		if (!span) return false;
		const [start, end] = span;
		const [first, last] = this.#selectedLines(start, end);
		const from = this.#lines[first];
		const to = this.#lineEnd(last);
		const block = this.#text.slice(from, to);
		if (!(dir < 0 ? this.#edit(from, from, `${block}\n`) : this.#edit(to, to, `\n${block}`))) return false;
		const shift = dir < 0 ? 0 : block.length + 1;
		this.#select(start + shift, end + shift);
		return true;
	}

	// #lineOf returns the index of the line that holds offset i.
	#lineOf(i: number): number {
		const lines = this.#lines;
		return bisect(lines.length, (k) => lines[k] > i) - 1;
	}

	// #lineEnd returns the offset of the end of line k, before its line break.
	#lineEnd(k: number): number {
		return k + 1 < this.#lines.length ? this.#lines[k + 1] - 1 : this.#text.length;
	}

	// #selectedLines returns the first and last line of the selection from start
	// to end. A selection that ends at the start of a line leaves that line out.
	#selectedLines(start: number, end: number): [number, number] {
		const first = this.#lineOf(start);
		let last = this.#lineOf(end);
		if (last > first && this.#lines[last] === end) last--;
		return [first, last];
	}

	// #gotoMark moves the caret to the next mark, or the previous with dir -1,
	// wrapping around. In a read-only field, which has no caret,
	// it selects the mark's text.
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

	// #reveal scrolls the character at offset i into view. Chrome 159 and
	// WebKit 26.5 don't scroll to a scripted selection. A temporary marker
	// outside the editable element scrolls every scroller around it.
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
		// Whole pixels, like scrollTop. Otherwise WebKit 26.5 cuts off the
		// line's bottom by the dropped fraction.
		const top = Math.floor(box.top - f.top);
		const marker = document.createElement("div");
		marker.style.cssText = `position:absolute;left:${box.left - f.left}px;top:${top}px;width:1px;height:${Math.max(1, Math.ceil(box.bottom - f.top) - top)}px`;
		frame.append(marker);
		marker.scrollIntoView({ block: "nearest", inline: "nearest" });
		marker.remove();
	}

	// Firefox 162 drops the selection when an undo step refers to text nodes
	// #apply replaced. The undo does nothing, and typing goes nowhere until a click.
	// The task restores the selection after the undo.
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
		this.#prunePairs();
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

	// While marks show, their text also describes the field.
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

	// With wrap="off", the sticky numbers cover the start of scrolled text.
	// Scroll padding as wide as them and the gap keeps the caret in sight.
	// Without it, Firefox stops scrolling back while the caret is under them.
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

	// #measureLines returns the gutter top of each line from lo to hi. That's
	// the line's first row, no longer a multiple of the line height once lines
	// wrap. A number centers on its line's first character, or on the line
	// break of an empty line.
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
		// rowTop returns the top of the row holding the character at s, else
		// null.
		const rowTop = (s: number): number | null => {
			if (s >= this.#full.length) return null;
			const [sn, so] = this.#point(s, false);
			const [en, eo] = this.#point(s + 1, true);
			r.setStart(sn, so);
			r.setEnd(en, eo);
			const b = r.getBoundingClientRect();
			return b.height > 0 ? b.top - base + b.height / 2 - lh / 2 : null;
		};
		// Chrome centers a character's rect 0.5 px above its row's middle. Line 1
		// sits at the padding, which gives the bias to correct the rest. A tall
		// glyph such as an emoji shifts its rect further, hence the 1 px cap.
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
