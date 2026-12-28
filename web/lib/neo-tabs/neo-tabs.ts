import { setAriaRef } from "../aria-ref";
import { boolAttr, warnBadAxis } from "../command";
import { logicalArrow } from "../direction";
import { cancelFirstLayout, onFirstLayout } from "../first-layout";
import { setState } from "../internal-state";
import { keepFocusOnStrip, setAttrIfChanged } from "../neo-morph-resilient";

// The attributes #sync writes on tabs, panels and the tablist, which a morph strips.
const MANAGED_ATTRS = [
	"role",
	"aria-selected",
	"aria-disabled",
	"aria-controls",
	"aria-labelledby",
	"aria-orientation",
	"tabindex",
	"hidden",
	"inert",
];

// Tabs whose `aria-disabled` mirrors `disabled`. On any other tab the page set it.
const mirrorsDisabled = new WeakSet<Element>();

function isDisabled(tab: Element): boolean {
	if (boolAttr(tab, "disabled", false)) return true;
	return tab.getAttribute("aria-disabled") === "true" && !mirrorsDisabled.has(tab);
}

// The easing rules depend only on the `easing`, `enter-animation` and
// `exit-animation` values. Attribute selectors on those let 1 document sheet
// serve every <neo-tabs>, which has no shadow root for a :host rule.
const easingSheet = new CSSStyleSheet();
const easingRules = new Set<string>();

function attrSel(name: string, value: string): string {
	return `[${name}="${CSS.escape(value)}"]`;
}

export class NeoTabs extends HTMLElement {
	static readonly observedAttributes = ["value", "orientation", "easing", "enter-animation", "exit-animation"];

	#internals: ElementInternals;

	constructor() {
		super();
		this.#internals = this.attachInternals();
	}

	#ready = false;
	#childObserver: MutationObserver | null = null;
	#attrObserver: MutationObserver | null = null;
	#previousActiveValue: string | null = null;
	#leavingPanel: HTMLElement | null = null;
	#leavingHandler: ((e: AnimationEvent) => void) | null = null;
	// Value of the tab that last held focus. A fat morph re-creates the
	// tab and blurs it to <body>; sync() reseats focus by value.
	#focusedTabValue: string | null = null;
	// Current selected value (source of truth). A fat morph dropping `value`
	// is no command. Keep this and re-reflect so the selection survives.
	#valueIntent: string | null = null;
	#reflectingValue = false;

	connectedCallback() {
		warnBadAxis(this);
		this.addEventListener("click", this.#onClick);
		this.addEventListener("keydown", this.#onKeyDown);
		this.addEventListener("focusin", this.#onFocusIn);
		this.addEventListener("focusout", this.#onFocusOut);

		// Re-sync on child changes because initial render races the parser,
		// and a fat-morph re-emitting tabs/panels needs re-linking by value.
		this.#childObserver = new MutationObserver(() => this.#sync());
		this.#childObserver.observe(this, { childList: true, subtree: true });
		this.#attrObserver = new MutationObserver((records) => {
			const own = records.filter((r) => this.#isPart(r.target));
			if (own.length === 0) return;
			const value = this.#resolvedValue();
			// #sync would end a running exit animation, as when a change handler
			// disables the tab just left.
			if (value === this.#previousActiveValue && own.every((r) => r.attributeName === "disabled")) {
				this.#syncDisabled(this.#tabs(), value);
				this.#attrObserver?.takeRecords();
				return;
			}
			this.#sync();
		});
		this.#attrObserver.observe(this, {
			subtree: true,
			attributes: true,
			attributeFilter: [...MANAGED_ATTRS, "disabled"],
		});

		this.#ready = true;
		this.#valueIntent = this.getAttribute("value");
		this.#syncEasing();
		this.#sync();
		// In the deep-link case a non-leading selected tab might already be
		// off-screen in a narrow tablist on the first paint. Jump to it
		// without animation so the page loads with the selection in view.
		onFirstLayout(this, () => this.#measureActiveTabScroll("auto"));
	}

	#syncEasing() {
		const raw = this.getAttribute("easing");
		if (raw === null) return;
		const trimmed = raw.trim() || "200ms";
		// Duration via --neo-duration-scale, timing via --neo-easing with
		// the author value as fallback. Theme + reduced-motion overrides
		// apply kit-wide, and vars unset resolves to the author's exact `<dur> <fn>`.
		const m = trimmed.match(/^(\d*\.?\d+(?:ms|s))\s*(.*)$/);
		const dur = m ? m[1] : "200ms";
		const fn = m?.[2].trim() ? m[2].trim() : "ease";
		const value = `calc(${dur} * var(--neo-duration-scale, 1)) ` + `var(--neo-easing, ${fn})`;
		const host = `neo-tabs${attrSel("easing", raw)}`;
		const enter = this.getAttribute("enter-animation");
		const exit = this.getAttribute("exit-animation");
		const rules: string[] = [];
		if (enter) {
			rules.push(
				`${host}${attrSel("enter-animation", enter)} > neo-tabpanel:not([hidden]):not(:state(leaving)) ` +
					`{ animation: ${enter} ${value} both; }`,
			);
		}
		if (exit) {
			rules.push(
				`${host}${attrSel("exit-animation", exit)} > neo-tabpanel:state(leaving) ` +
					`{ animation: ${exit} ${value} both; }`,
			);
		}
		if (!enter && !exit) {
			// Fall back to opacity crossfade via the [hidden] override.
			// Like the `enter` and `exit` checks, the selector treats
			// an empty animation attribute as absent.
			rules.push(
				`${host}:not([enter-animation]:not([enter-animation=""])):not([exit-animation]:not([exit-animation=""])) ` +
					`> neo-tabpanel { transition: ${value}; }`,
			);
		}
		for (const rule of rules) {
			if (easingRules.has(rule)) continue;
			easingRules.add(rule);
			try {
				easingSheet.insertRule(rule, easingSheet.cssRules.length);
			} catch {
				console.warn(`<neo-tabs>: invalid easing or animation value in: ${rule}`);
			}
		}
		if (!document.adoptedStyleSheets.includes(easingSheet)) {
			document.adoptedStyleSheets = [...document.adoptedStyleSheets, easingSheet];
		}
	}

	// A tab, panel or tablist of this <neo-tabs>, not of one nested in a panel.
	#isPart(node: Node): boolean {
		if (!(node instanceof Element)) return false;
		const n = node.localName;
		if (n !== "neo-tab" && n !== "neo-tabpanel" && n !== "neo-tablist") return false;
		return node.closest("neo-tabs") === this;
	}

	disconnectedCallback() {
		cancelFirstLayout(this);
		this.removeEventListener("click", this.#onClick);
		this.removeEventListener("keydown", this.#onKeyDown);
		this.removeEventListener("focusin", this.#onFocusIn);
		this.removeEventListener("focusout", this.#onFocusOut);
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.#attrObserver?.disconnect();
		this.#attrObserver = null;
		if (this.#leavingPanel && this.#leavingHandler) {
			this.#leavingPanel.removeEventListener("animationend", this.#leavingHandler);
		}
		this.#leavingPanel = null;
		this.#leavingHandler = null;
		this.#ready = false;
	}

	attributeChangedCallback(name: string, _old: string | null, newValue: string | null) {
		if (!this.#ready) return;
		if (name === "easing" || name === "enter-animation" || name === "exit-animation") {
			this.#syncEasing();
			return;
		}
		if (name === "value") {
			// Our own re-reflect write (keep-on-absent branch); not a command.
			if (this.#reflectingValue) return;
			// Fat morph dropped `value`. No command; keep the current selection.
			// Re-reflect so the attribute stays the state mirror,
			// blocking a reset to the first tab.
			if (newValue === null) {
				this.#reflectValue();
				this.#sync();
				return;
			}
			this.#valueIntent = newValue;
			this.#sync();
			return;
		}
		this.#sync();
	}

	get value(): string | null {
		return this.#valueIntent;
	}

	set value(v: string | null) {
		this.#valueIntent = v;
		this.#reflectValue();
		this.#sync();
	}

	// Re-assert `value` from intent after a morph stripped it (or after the
	// setter changed it), guarded so the write isn't read back as a command.
	#reflectValue() {
		this.#reflectingValue = true;
		try {
			if (this.#valueIntent === null) this.removeAttribute("value");
			else if (this.getAttribute("value") !== this.#valueIntent) {
				this.setAttribute("value", this.#valueIntent);
			}
		} finally {
			this.#reflectingValue = false;
		}
	}

	#tabs(): HTMLElement[] {
		return Array.from(this.querySelectorAll<HTMLElement>("neo-tablist > neo-tab")).filter((t) => this.#isPart(t));
	}

	#panels(): HTMLElement[] {
		return Array.from(this.querySelectorAll<HTMLElement>(":scope > neo-tabpanel"));
	}

	#resolvedValue(): string | null {
		const explicit = this.getAttribute("value");
		if (explicit !== null) return explicit;
		// Fall back to first enabled tab so panels show something.
		const first = this.#tabs().find((t) => !isDisabled(t));
		return first?.getAttribute("value") ?? null;
	}

	// Mirror `disabled` and place the tab stop on the selected tab, or on the
	// first enabled one if the selected tab is disabled.
	#syncDisabled(tabs: HTMLElement[], value: string | null) {
		for (const tab of tabs) {
			if (boolAttr(tab, "disabled", false)) {
				setAttrIfChanged(tab, "aria-disabled", "true");
				mirrorsDisabled.add(tab);
			} else if (mirrorsDisabled.delete(tab)) {
				tab.removeAttribute("aria-disabled");
			}
		}
		const enabled = tabs.filter((t) => !isDisabled(t));
		const stop = enabled.find((t) => t.getAttribute("value") === value) ?? enabled[0];
		for (const tab of tabs) setAttrIfChanged(tab, "tabindex", tab === stop ? "0" : "-1");
	}

	#sync() {
		const value = this.#resolvedValue();
		const orientation = this.getAttribute("orientation") === "vertical" ? "vertical" : "horizontal";

		const tabs = this.#tabs();
		const panels = this.#panels();
		const byValue = (els: HTMLElement[], v: string | null) =>
			v === null ? [] : els.filter((el) => el.getAttribute("value") === v).slice(0, 1);
		for (const tab of tabs) {
			const v = tab.getAttribute("value");
			const selected = v !== null && v === value;
			// A morph strips the role stamped in the child's connectedCallback
			// (absent from SSR) and never re-fires it; re-assert here.
			if (!tab.hasAttribute("role")) tab.setAttribute("role", "tab");
			setAttrIfChanged(tab, "aria-selected", String(selected));
			setAriaRef(tab, "aria-controls", byValue(panels, v));
		}
		this.#syncDisabled(tabs, value);

		// Direction derived from the value transition, and published as a
		// custom state because an attribute would be wiped by the next morph
		// mid-animation.
		const newIdx = tabs.findIndex((t) => t.getAttribute("value") === value);
		const oldIdx =
			this.#previousActiveValue !== null
				? tabs.findIndex((t) => t.getAttribute("value") === this.#previousActiveValue)
				: -1;
		if (newIdx >= 0 && oldIdx >= 0 && newIdx !== oldIdx) {
			const forward = newIdx > oldIdx;
			setState(this.#internals, "forward", forward);
			setState(this.#internals, "backward", !forward);
		}

		const newActivePanel = panels.find((p) => p.getAttribute("value") === value);
		const oldActivePanel =
			this.#previousActiveValue !== null && this.#previousActiveValue !== value
				? panels.find((p) => p.getAttribute("value") === this.#previousActiveValue)
				: null;
		const exitAnim = this.getAttribute("exit-animation");

		this.#finalizeLeaving();

		for (const panel of panels) {
			if (!panel.hasAttribute("role")) panel.setAttribute("role", "tabpanel");
			setAriaRef(panel, "aria-labelledby", byValue(tabs, panel.getAttribute("value")));

			const isActive = panel === newActivePanel;
			const isLeaving = panel === oldActivePanel && !!exitAnim;

			if (isActive) {
				panel.removeAttribute("hidden");
				setLeaving(panel, false);
				panel.removeAttribute("inert");
			} else if (isLeaving) {
				panel.removeAttribute("hidden");
				setLeaving(panel, true);
				panel.removeAttribute("inert");
				this.#leavingPanel = panel;
				this.#leavingHandler = (e: AnimationEvent) => {
					if (e.target !== panel) return;
					this.#finalizeLeaving();
				};
				panel.addEventListener("animationend", this.#leavingHandler);
			} else {
				setAttrIfChanged(panel, "hidden", "");
				setLeaving(panel, false);
				// The crossfade fallback keeps [hidden] panels at display:block;
				// `inert` keeps their descendants out of focus / a11y tree.
				setAttrIfChanged(panel, "inert", "");
			}

			// Tab stop the panel only when active/leaving, has content,
			// and has no focusable descendant. Otherwise focus lands here for
			// no reason and the browser scroll-into-view's the layout.
			const hasContent = panel.firstElementChild !== null || (panel.textContent ?? "").trim() !== "";
			const hasFocusable = panel.querySelector(
				"a[href], button:not([disabled]), input:not([disabled])," +
					"select:not([disabled]), textarea:not([disabled])," +
					"[tabindex]:not([tabindex='-1']), [contenteditable]:not([contenteditable='false'])",
			);
			const wantsFocus = (isActive || isLeaving) && hasContent && !hasFocusable;
			setAttrIfChanged(panel, "tabindex", wantsFocus ? "0" : "-1");
			keepFocusOnStrip(panel);
		}

		this.#previousActiveValue = value;

		for (const list of this.querySelectorAll("neo-tablist")) {
			if (!this.#isPart(list)) continue;
			if (!list.hasAttribute("role")) list.setAttribute("role", "tablist");
			setAttrIfChanged(list, "aria-orientation", orientation);
		}

		this.#restoreFocusIfLost();
		// Drop the records of the writes above. Re-running #sync on them would
		// end a running exit animation through #finalizeLeaving.
		this.#attrObserver?.takeRecords();
	}

	// Reseat focus on the tab matching focusedTabValue when a morph
	// re-created it and dropped focus to <body>. No-op when focus is still
	// inside (normal sync) or moved elsewhere; drops a vanished target.
	#restoreFocusIfLost() {
		if (this.#focusedTabValue === null) return;
		if (this.contains(document.activeElement)) return;
		const ae = document.activeElement;
		if (ae && ae !== document.body) return;
		const tab = this.#tabs().find((t) => t.getAttribute("value") === this.#focusedTabValue);
		if (!tab) {
			this.#focusedTabValue = null;
			return;
		}
		tab.focus();
	}

	#onFocusIn = (e: FocusEvent) => {
		const tab = (e.target as Element | null)?.closest<HTMLElement>("neo-tab");
		this.#focusedTabValue = tab && this.#isPart(tab) ? tab.getAttribute("value") : null;
	};

	#onFocusOut = (e: FocusEvent) => {
		const next = e.relatedTarget as Node | null;
		if (next && this.contains(next)) return;
		if (next) {
			this.#focusedTabValue = null;
			return;
		}
		// A blur to nothing comes from a morph re-creating the tab (sync()
		// restores first, same microtask checkpoint) or a real click-away / Escape.
		// If focus is still gone after sync() ran, it was the user.
		queueMicrotask(() => {
			if (this.contains(document.activeElement)) return;
			this.#focusedTabValue = null;
		});
	};

	// Hide the leaving panel and clear tracking.
	// Called from animationend (natural finish) and from sync()
	// (new transition starting before the previous one finished).
	#finalizeLeaving() {
		const panel = this.#leavingPanel;
		if (!panel) return;
		if (this.#leavingHandler) {
			panel.removeEventListener("animationend", this.#leavingHandler);
		}
		setAttrIfChanged(panel, "hidden", "");
		setLeaving(panel, false);
		setAttrIfChanged(panel, "tabindex", "-1");
		setAttrIfChanged(panel, "inert", "");
		this.#attrObserver?.takeRecords();
		this.#leavingPanel = null;
		this.#leavingHandler = null;
	}

	#onClick = (e: MouseEvent) => {
		const tab = (e.target as Element | null)?.closest<HTMLElement>("neo-tab");
		if (!tab || !this.#isPart(tab)) return;
		if (isDisabled(tab)) return;
		const v = tab.getAttribute("value");
		if (v === null) return;
		this.#commit(v);
		tab.focus();
	};

	#onKeyDown = (e: KeyboardEvent) => {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
		const focused = (e.target as Element | null)?.closest<HTMLElement>("neo-tab");
		if (!focused || !this.#isPart(focused)) return;

		const tabs = this.#tabs().filter((t) => !isDisabled(t));
		if (tabs.length === 0) return;
		const idx = tabs.indexOf(focused);

		const vertical = this.getAttribute("orientation") === "vertical";
		const prev = vertical ? "ArrowUp" : "ArrowLeft";
		const next = vertical ? "ArrowDown" : "ArrowRight";

		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			const v = focused.getAttribute("value");
			if (v !== null && !isDisabled(focused)) this.#commit(v);
			return;
		}

		const key = logicalArrow(this, e.key);
		let target = -1;
		if (key === prev) target = idx <= 0 ? tabs.length - 1 : idx - 1;
		else if (key === next) {
			target = idx < 0 || idx >= tabs.length - 1 ? 0 : idx + 1;
		} else if (e.key === "Home") target = 0;
		else if (e.key === "End") target = tabs.length - 1;
		else return;

		e.preventDefault();
		const moveTo = tabs[target];
		moveTo.focus();
		if (boolAttr(this, "auto-activate", false)) {
			const v = moveTo.getAttribute("value");
			if (v !== null) this.#commit(v);
		}
	};

	#commit(value: string) {
		if (this.#valueIntent === value) return;
		// Intent is the source of truth; reflect to the attribute (guarded)
		// so resolvedValue() and CSS-free a11y state stay consistent.
		this.#valueIntent = value;
		this.#reflectValue();
		this.#sync();
		this.dispatchEvent(
			new CustomEvent("neo-tabs-change", {
				bubbles: true,
				detail: { value },
			}),
		);
		this.#measureActiveTabScroll("smooth")?.();
	}

	// Returns the scroll that centers the active tab in the tablist's strip.
	// Not Element.scrollIntoView, whose inline option walks every scrollable
	// ancestor and would scroll the page too; only the tablist's own
	// scrollLeft/scrollTop is touched. scrollTo clamps, which keeps
	// first/last flush with no slack. Position derived from
	// getBoundingClientRect + scroll offset, not offsetLeft/offsetTop,
	// whose reference is the nearest positioned ancestor (not the tablist).
	#measureActiveTabScroll(behavior: ScrollBehavior): (() => void) | undefined {
		const value = this.#resolvedValue();
		const tab = this.#tabs().find((t) => t.getAttribute("value") === value);
		if (!tab) return;
		const tablist = tab.parentElement as HTMLElement | null;
		if (!tablist) return;
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const b = reduced ? "auto" : behavior;
		const tabRect = tab.getBoundingClientRect();
		const tlRect = tablist.getBoundingClientRect();
		if (this.getAttribute("orientation") === "vertical") {
			const tabTopInList = tabRect.top - tlRect.top + tablist.scrollTop;
			const top = tabTopInList - (tablist.clientHeight - tabRect.height) / 2;
			return () => tablist.scrollTo({ top, behavior: b });
		} else {
			const tabLeftInList = tabRect.left - tlRect.left + tablist.scrollLeft;
			const left = tabLeftInList - (tablist.clientWidth - tabRect.width) / 2;
			return () => tablist.scrollTo({ left, behavior: b });
		}
	}
}

// <neo-tablist>, <neo-tab> and <neo-tabpanel> are minimal markers.
// All behaviour lives on the parent <neo-tabs>.
// These just stamp default ARIA roles for unstyled markup.
export class NeoTabList extends HTMLElement {
	connectedCallback() {
		if (!this.hasAttribute("role")) this.setAttribute("role", "tablist");
	}
}

export class NeoTab extends HTMLElement {
	connectedCallback() {
		if (!this.hasAttribute("role")) this.setAttribute("role", "tab");
	}
}

export class NeoTabPanel extends HTMLElement {
	#internals = this.attachInternals();

	connectedCallback() {
		if (!this.hasAttribute("role")) this.setAttribute("role", "tabpanel");
	}

	// Exit-animation marker, set by the parent <neo-tabs>. A custom state,
	// not an attribute, because a morph landing mid-animation would strip
	// the attribute, cancel the animation without an `animationend`,
	// and strand the outgoing panel visible.
	setLeaving(on: boolean): void {
		setState(this.#internals, "leaving", on);
	}
}

function setLeaving(panel: HTMLElement, on: boolean): void {
	if (panel instanceof NeoTabPanel) panel.setLeaving(on);
}

if (!customElements.get("neo-tabs")) {
	customElements.define("neo-tabs", NeoTabs);
}
if (!customElements.get("neo-tablist")) {
	customElements.define("neo-tablist", NeoTabList);
}
if (!customElements.get("neo-tab")) {
	customElements.define("neo-tab", NeoTab);
}
if (!customElements.get("neo-tabpanel")) {
	customElements.define("neo-tabpanel", NeoTabPanel);
}
