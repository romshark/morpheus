// 2-thumb slider sharing <neo-slider>'s markup. Internals render into a
// shadow root on connect with no <slot>. A fat morph of value-min /
// value-max keeps the same thumb and fill nodes, and the `easing` transition
// runs instead of rebuilding and snapping.

import { boolAttr } from "../command";
import { isRTL, logicalArrow } from "../direction";
import { setState } from "../internal-state";
import {
	collectMarks,
	type MarkRailConfig,
	type MarkSpec,
	markValueNearPointer,
	measureMarkLabelOverlaps,
	renderMarks as renderMarkRail,
	syncHoveredMarkLabel,
	syncActiveMarkLabelVisibility as syncMarkLabelVisibility,
} from "../neo-marks";
import tooltipCss from "../neo-tooltip/tooltip-pill.css";
import { num } from "../num";
import { scopeCssToHost, setTextInPlace } from "../shadow-utils";
import { decimalDigits, snapToGrid, stepOnGrid } from "../step-grid";
import { TooltipController } from "../tooltip-controller";
import sliderRangeCss from "./neo-slider-range.css";

const ATTR_MIN = "min";
const ATTR_MAX = "max";
const ATTR_STEP = "step";
const ATTR_VALUE_MIN = "value-min";
const ATTR_VALUE_MAX = "value-max";
const ATTR_LABEL = "label";
const ATTR_UNIT = "unit";
const ATTR_HIDE_VALUE = "hide-value";
const ATTR_HIDE_TOOLTIP = "hide-tooltip";
const ATTR_VERTICAL = "vertical";
const ATTR_EASING = "easing";
const ATTR_DISABLED = "disabled";
const ATTR_STATIC_MARKS = "static-marks";

type Side = "min" | "max";

const MARK_CFG: MarkRailConfig = {
	markAttr: "data-neo-slider-mark",
	anchorAttr: "data-neo-slider-anchor",
	markLabelAttr: "data-neo-slider-mark-label",
	anchorPart: "anchor",
};

// The whole module stylesheet, tag selectors rewritten to `:host`,
// adopted into every instance's shadow root. Built once and shared.
// The internals live in the shadow so a fat morph of the light host can't wipe them.
// The thumb / fill nodes persist, and an `easing` transition runs on a plain value
// change instead of snapping after a rebuild. The tooltip pill CSS is adopted here too
// because both thumbs' [data-neo-tooltip-host] bubbles live inside this shadow root
// and global tooltip rules cannot reach them.
const SHEET = new CSSStyleSheet();
SHEET.replaceSync(`${scopeCssToHost(sliderRangeCss, "neo-slider-range")}\n${tooltipCss}`);

export class NeoSliderRange extends HTMLElement {
	static readonly observedAttributes = [
		ATTR_MIN,
		ATTR_MAX,
		ATTR_STEP,
		ATTR_VALUE_MIN,
		ATTR_VALUE_MAX,
		ATTR_LABEL,
		ATTR_UNIT,
		ATTR_HIDE_VALUE,
		ATTR_HIDE_TOOLTIP,
		ATTR_VERTICAL,
		ATTR_EASING,
		ATTR_DISABLED,
		ATTR_STATIC_MARKS,
		// Observed so a runtime aria-label change refreshes the derived
		// min/max accessible names (see #syncAriaMeta).
		"aria-label",
	];

	#rendered = false;
	// Current thumb values; `value-min`/`value-max` reflect them (see command).
	// Source of truth so a fat morph that strips either attribute keeps that thumb
	// where it is instead of snapping to the rail end. Raw (per-thumb clamp to
	// [min,max], no cross-ordering); the public getters sort the pair.
	#valueMinIntent = 0;
	#valueMaxIntent = 0;
	// writeValue()/reflect write the value attributes via setAttribute, which
	// would otherwise be read back as a command in attributeChangedCallback.
	#reflectingValue = false;
	#headerEl: HTMLElement | null = null;
	#labelEl: HTMLElement | null = null;
	#outputEl: HTMLElement | null = null;
	#valueMinEl: HTMLElement | null = null;
	#valueMaxEl: HTMLElement | null = null;
	#unitEl: HTMLElement | null = null;
	#trackEl: HTMLElement | null = null;
	#fillEl: HTMLElement | null = null;
	#thumbMinEl: HTMLElement | null = null;
	#thumbMaxEl: HTMLElement | null = null;
	// Host elements wrapping each thumb; the controllers manage the value
	// bubbles on them without a registered <neo-tooltip>. Null when hide-tooltip.
	#tooltipMinEl: HTMLElement | null = null;
	#tooltipMaxEl: HTMLElement | null = null;
	#tooltipMinCtrl: TooltipController | null = null;
	#tooltipMaxCtrl: TooltipController | null = null;
	#marksEl: HTMLElement | null = null;
	#marks: MarkSpec[] = [];
	// Glyph templates cloned into every rail dot and into both thumbs,
	// same as <neo-slider>. Null when the author declares no template.
	#anchorTemplate: DocumentFragment | null = null;
	#thumbTemplate: DocumentFragment | null = null;
	#childObserver: MutationObserver | null = null;
	#renderTransitionTimer: number | null = null;
	#dragPointerId: number | null = null;
	#dragWhich: Side | null = null;
	#dragStartX = 0;
	#dragStartY = 0;
	#dragStartMin = 0;
	#dragStartMax = 0;
	#dragStarted = false;
	// Track rect captured at drag start; reused each move so a captured pointer
	// doesn't force a layout flush per frame. Refreshed on scroll/resize.
	#dragTrackRect: DOMRect | null = null;
	#dragMirrored = false;
	// Follow-drag baseline. The side whose tooltip follows the thumb, and that
	// thumb's position (%) when the drag crossed its threshold (see #syncValues).
	#followSide: Side | null = null;
	#followBasePct = 0;
	// Signature of the active-mark band [lo, hi] at the last mark sync;
	// NaN forces the next #syncMarkActive to run. Reset on re-render.
	#lastActiveBelowLo = NaN;
	#lastActiveAtOrBelowHi = NaN;
	#tooltipTrackFrame: number | null = null;
	#tooltipTrackStartedAt = 0;
	#markResizeObserver: ResizeObserver | null = null;
	#markLayoutFrame: number | null = null;

	#internals: ElementInternals;

	constructor() {
		super();
		this.#internals = this.attachInternals();
	}

	connectedCallback() {
		if (!this.shadowRoot) {
			const root = this.attachShadow({ mode: "open" });
			root.adoptedStyleSheets = [SHEET];
		}
		this.#adoptValueAttr("min");
		this.#adoptValueAttr("max");
		this.#render();
		// On a reconnect #render early-returns (internals persist).
		// The tooltip controllers disconnected on the prior detach must re-bind
		// their window listeners here. Idempotent when already connected.
		this.#tooltipMinCtrl?.connect();
		this.#tooltipMaxCtrl?.connect();
		// Rect-invalidators live for the element's lifetime, not per drag, to
		// avoid churning listener objects each drag. #invalidateDragRect no-ops
		// unless a drag is active. A reconnect re-adds harmlessly because
		// addEventListener dedupes.
		window.addEventListener("scroll", this.#invalidateDragRect, true);
		window.addEventListener("resize", this.#invalidateDragRect);
		this.#syncAll();
		this.#observeMarkLayout();
		this.#scheduleMarkLayoutSync();
		this.#observeChildren();
		// Focus events cross the shadow boundary and still fire on the host.
		// The active-mark-label preference reads which thumb holds focus
		// from the shadow's activeElement.
		this.addEventListener("focusin", this.#onFocusChange);
		this.addEventListener("focusout", this.#onFocusChange);
	}

	disconnectedCallback() {
		this.#endDrag();
		window.removeEventListener("scroll", this.#invalidateDragRect, true);
		window.removeEventListener("resize", this.#invalidateDragRect);
		this.removeEventListener("focusin", this.#onFocusChange);
		this.removeEventListener("focusout", this.#onFocusChange);
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.#markResizeObserver?.disconnect();
		this.#markResizeObserver = null;
		if (this.#markLayoutFrame !== null) {
			window.cancelAnimationFrame(this.#markLayoutFrame);
			this.#markLayoutFrame = null;
		}
		if (this.#renderTransitionTimer !== null) {
			window.clearTimeout(this.#renderTransitionTimer);
			this.#renderTransitionTimer = null;
		}
		this.#stopTooltipTracking();
		this.#tooltipMinCtrl?.disconnect();
		this.#tooltipMaxCtrl?.disconnect();
	}

	// When focus moves between (or away from) the shadow's thumbs / value fields,
	// re-resolve which mark label stays visible. The min-thumb preference is read live
	// from the shadow's activeElement instead of a per-part field.
	#onFocusChange = () => {
		this.#syncActiveMarkLabelVisibility();
	};

	#minThumbFocused(): boolean {
		return this.shadowRoot?.activeElement === this.#thumbMinEl;
	}

	// Author marks are [data-neo-slider-mark] light children; the rendered
	// dots/labels live in the shadow. A morph that changes the light marks
	// won't touch the shadow. This observer re-collects and re-renders the rail.
	// The rendered internals themselves are shadow-only and never wiped.
	#observeChildren() {
		if (this.#childObserver) return;
		this.#childObserver = new MutationObserver((mutations) => {
			if (!this.#rendered) return;
			if (!this.#markSourceChanged(mutations)) return;
			this.#captureUserContent();
			this.#renderMarks();
			// Apply the current values to the fresh dots/labels. A marks-only
			// morph fires no attribute change. Without this call nothing runs
			// #syncValues and the active state would wait until the first interaction.
			this.#syncValues();
		});
		this.#childObserver.observe(this, {
			childList: true,
			subtree: true,
			characterData: true,
			attributes: true,
		});
	}

	#markSourceChanged(mutations: MutationRecord[]): boolean {
		for (const mutation of mutations) {
			if (mutation.type === "childList") {
				if (mutation.target === this || this.#nodeWithinMark(mutation.target)) return true;
				continue;
			}
			if (mutation.type === "characterData") {
				if (this.#nodeWithinMark(mutation.target)) return true;
				continue;
			}
			if (mutation.type === "attributes") {
				if (mutation.attributeName === MARK_CFG.markAttr || this.#nodeWithinMark(mutation.target)) return true;
			}
		}
		return false;
	}

	#nodeWithinMark(node: Node): boolean {
		const el = node instanceof Element ? node : node.parentElement;
		return el?.closest(`[${MARK_CFG.markAttr}]`) !== null;
	}

	attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null) {
		if (!this.#rendered) return;
		if (name === ATTR_LABEL) {
			this.#syncLabel();
			this.#syncHeaderVisibility();
			this.#syncAriaMeta();
		} else if (name === "aria-label") this.#syncAriaMeta();
		else if (name === ATTR_UNIT) this.#syncUnit();
		else if (name === ATTR_HIDE_VALUE) {
			this.#syncValueVisibility();
			this.#syncHeaderVisibility();
		} else if (name === ATTR_HIDE_TOOLTIP) this.#rebuild();
		else if (name === ATTR_VERTICAL) {
			this.#orderThumbsForOrientation();
			this.#renderMarks();
			this.#syncAriaMeta();
			this.#syncValues();
		} else if (name === ATTR_EASING) this.#syncEasing();
		else if (name === ATTR_DISABLED) this.#syncDisabled();
		else if (name === ATTR_MIN || name === ATTR_MAX) {
			// Re-clamp both thumbs into the new rail before rendering.
			this.#valueMinIntent = this.#clampToRail(this.#valueMinIntent);
			this.#valueMaxIntent = this.#clampToRail(this.#valueMaxIntent);
			this.#reflectValues();
			this.#renderMarks();
			this.#syncAriaMeta();
			this.#syncValues();
		} else if (name === ATTR_VALUE_MIN || name === ATTR_VALUE_MAX) {
			// Our own guarded reflect; not a command.
			if (this.#reflectingValue) return;
			const side: Side = name === ATTR_VALUE_MIN ? "min" : "max";
			// Absent: no command, keep this thumb's value; re-reflect so the attribute
			// stays the state mirror. Handled per-side, a morph may strip only one.
			if (newValue === null) {
				this.#reflectValues();
				this.#syncValues();
				return;
			}
			// Ignore a write equal to this thumb's current value.
			// A 2-way binding echoes every input back into these attributes,
			// which would otherwise re-run the sync.
			const dflt = side === "min" ? this.min : this.max;
			const parsed = this.#clampToRail(num(newValue, dflt));
			const cur = side === "min" ? this.#valueMinIntent : this.#valueMaxIntent;
			if (parsed === cur) return;
			if (side === "min") this.#valueMinIntent = parsed;
			else this.#valueMaxIntent = parsed;
			this.#syncValues();
		} else this.#syncValues();
		void newValue;
	}

	get min(): number {
		return num(this.getAttribute(ATTR_MIN), 0);
	}

	get max(): number {
		const m = num(this.getAttribute(ATTR_MAX), 100);
		return m > this.min ? m : this.min + 1;
	}

	get step(): number {
		const s = num(this.getAttribute(ATTR_STEP), 1);
		return s > 0 ? s : 1;
	}

	// Public getters sort the pair so external updates may cross without leaving
	// the rendered range inverted. Read the intents (the source of truth),
	// not the attributes, which keeps state when a morph strips either.
	get valueMin(): number {
		return Math.min(this.#valueMinIntent, this.#valueMaxIntent);
	}

	get valueMax(): number {
		return Math.max(this.#valueMinIntent, this.#valueMaxIntent);
	}

	set valueMin(v: number) {
		this.#writeValue("min", this.#clampSnap(v, this.min, this.max));
	}

	set valueMax(v: number) {
		this.#writeValue("max", this.#clampSnap(v, this.min, this.max));
	}

	// Adopt this thumb's attribute into its intent. Called from connect
	// (no attribute defaults to the rail end so a no-value range spans the whole rail)
	// and from an explicit attribute change. Absence with a prior intent
	// is handled by the caller, which re-reflects instead of adopting.
	#adoptValueAttr(side: Side) {
		const attr = side === "min" ? ATTR_VALUE_MIN : ATTR_VALUE_MAX;
		const dflt = side === "min" ? this.min : this.max;
		const raw = this.getAttribute(attr);
		const v = this.#clampToRail(raw === null ? dflt : num(raw, dflt));
		if (side === "min") this.#valueMinIntent = v;
		else this.#valueMaxIntent = v;
	}

	// Per-thumb clamp to [min, max] without normalizing against the other
	// endpoint; the public getters sort the pair.
	#clampToRail(v: number): number {
		return Math.min(this.max, Math.max(this.min, v));
	}

	// Single writer per thumb. Updates the intent, reflects to the attribute
	// (guarded so it isn't read back as a command), and re-renders.
	#writeValue(side: Side, v: number) {
		if (side === "min") this.#valueMinIntent = v;
		else this.#valueMaxIntent = v;
		this.#reflectValues();
		this.#syncValues();
	}

	// State -> attributes, guarded so the reflect isn't read back as a
	// command in attributeChangedCallback.
	#reflectValues() {
		this.#reflectingValue = true;
		try {
			this.setAttribute(ATTR_VALUE_MIN, String(this.#valueMinIntent));
			this.setAttribute(ATTR_VALUE_MAX, String(this.#valueMaxIntent));
		} finally {
			this.#reflectingValue = false;
		}
	}

	#render() {
		if (this.#rendered) return;
		const root = this.shadowRoot;
		if (!root) return;
		this.#rendered = true;
		setState(this.#internals, "rendering", true);

		// A rebuild replaces the old tooltip hosts; drop the stale
		// controllers (and their window listeners) before the rebuild.
		this.#tooltipMinCtrl?.disconnect();
		this.#tooltipMaxCtrl?.disconnect();
		this.#tooltipMinCtrl = null;
		this.#tooltipMaxCtrl = null;

		this.#captureUserContent();

		// `part` exposes each internal to page CSS via
		// `neo-slider-range::part(<name>)`, the only styling hook across
		// the shadow boundary.
		this.#headerEl = part(document.createElement("div"), "header");
		this.#headerEl.setAttribute("data-neo-slider-header", "");

		this.#labelEl = part(document.createElement("span"), "label");
		this.#labelEl.setAttribute("data-neo-slider-label", "");

		this.#outputEl = part(document.createElement("span"), "output");
		this.#outputEl.setAttribute("data-neo-slider-output", "");

		this.#valueMinEl = this.#makeValueField("min");
		this.#valueMaxEl = this.#makeValueField("max");

		const separatorEl = part(document.createElement("span"), "separator");
		separatorEl.setAttribute("data-neo-slider-separator", "");
		separatorEl.setAttribute("aria-hidden", "true");
		separatorEl.textContent = "-";

		this.#unitEl = part(document.createElement("span"), "unit");
		this.#unitEl.setAttribute("data-neo-slider-unit", "");

		this.#outputEl.appendChild(this.#valueMinEl);
		this.#outputEl.appendChild(separatorEl);
		this.#outputEl.appendChild(this.#valueMaxEl);
		this.#outputEl.appendChild(this.#unitEl);
		this.#headerEl.appendChild(this.#labelEl);
		this.#headerEl.appendChild(this.#outputEl);

		this.#trackEl = part(document.createElement("div"), "track");
		this.#trackEl.setAttribute("data-neo-slider-track", "");

		this.#fillEl = part(document.createElement("div"), "fill");
		this.#fillEl.setAttribute("data-neo-slider-fill", "");
		this.#trackEl.appendChild(this.#fillEl);

		this.#thumbMinEl = this.#makeThumb("min");
		this.#thumbMaxEl = this.#makeThumb("max");

		if (boolAttr(this, ATTR_HIDE_TOOLTIP, false)) {
			this.#tooltipMinEl = null;
			this.#tooltipMaxEl = null;
			this.#trackEl.appendChild(this.#thumbMinEl);
			this.#trackEl.appendChild(this.#thumbMaxEl);
		} else {
			const min = this.#wrapTooltip(this.#thumbMinEl, this.valueMin);
			const max = this.#wrapTooltip(this.#thumbMaxEl, this.valueMax);
			this.#tooltipMinEl = min.host;
			this.#tooltipMaxEl = max.host;
			this.#tooltipMinCtrl = min.ctrl;
			this.#tooltipMaxCtrl = max.ctrl;
			this.#trackEl.appendChild(this.#tooltipMinEl);
			this.#trackEl.appendChild(this.#tooltipMaxEl);
		}

		this.#marksEl = part(document.createElement("div"), "marks");
		this.#marksEl.setAttribute("data-neo-slider-marks", "");

		root.replaceChildren(this.#headerEl, this.#trackEl, this.#marksEl);

		this.#trackEl.addEventListener("pointerdown", this.#onTrackPointerDown);
		this.addEventListener("keydown", this.#clearPointerFocus);
		this.addEventListener("focusout", this.#clearPointerFocus);
		this.#trackEl.addEventListener("pointermove", this.#onTrackMarkPointerMove);
		this.#trackEl.addEventListener("pointerleave", this.#onTrackMarkPointerLeave);
		// Drag listeners bound once here, not per pointerdown, because each
		// add/removeEventListener pair allocates a listener object that lives
		// until GC. All 4 short-circuit on `#dragPointerId` and stay inert
		// until a drag is active. The track lives in the shadow and
		// persists across morphs, and these survive a reconnect.
		this.#trackEl.addEventListener("pointermove", this.#onTrackPointerMove);
		this.#trackEl.addEventListener("pointerup", this.#onTrackPointerUp);
		this.#trackEl.addEventListener("pointercancel", this.#onTrackPointerCancel);
		this.#trackEl.addEventListener("lostpointercapture", this.#onTrackLostPointerCapture);
		// Delegate from the marks row rather than per-label listeners.
		this.#marksEl.addEventListener("click", this.#onMarkLabelClick);
		this.#marksEl.addEventListener("pointermove", this.#onMarkLabelPointerMove);
		this.#marksEl.addEventListener("pointerleave", this.#onMarkLabelPointerLeave);
		this.#orderThumbsForOrientation();
		// Bind now that the hosts are in the shadow tree. Idempotent, which
		// makes the connectedCallback re-connect on a reconnect a no-op.
		this.#tooltipMinCtrl?.connect();
		this.#tooltipMaxCtrl?.connect();
		this.#renderMarks();
	}

	// Order thumb hosts so tab order matches visual order. Vertical swaps so
	// the top (max) thumb is reached first when tabbing in from the value field above.
	#orderThumbsForOrientation() {
		if (!this.#trackEl) return;
		const minHost = this.#tooltipMinEl ?? this.#thumbMinEl;
		const maxHost = this.#tooltipMaxEl ?? this.#thumbMaxEl;
		if (!minHost || !maxHost) return;
		if (this.#isVertical()) {
			this.#trackEl.insertBefore(maxHost, minHost);
		} else {
			this.#trackEl.insertBefore(minHost, maxHost);
		}
	}

	#captureUserContent() {
		const anchorTmpl = this.querySelector<HTMLTemplateElement>(":scope > template[data-neo-slider-anchor]");
		this.#anchorTemplate = anchorTmpl ? anchorTmpl.content : null;

		const thumbTmpl = this.querySelector<HTMLTemplateElement>(":scope > template[data-neo-slider-thumb]");
		this.#thumbTemplate = thumbTmpl ? thumbTmpl.content : null;

		this.#marks = collectMarks(this, MARK_CFG);
	}

	// Anchor dots on the rail + labels beneath, same as <neo-slider>.
	// Active state (inside the [valueMin, valueMax] band) is applied
	// separately by syncMarkActive.
	#renderMarks() {
		if (!this.#trackEl || !this.#marksEl) return;
		// Dots are rebuilt; force the next #syncMarkActive to re-tag them.
		this.#lastActiveBelowLo = NaN;
		this.#lastActiveAtOrBelowHi = NaN;
		renderMarkRail(this.#marks, this.#trackEl, this.#marksEl, {
			min: this.min,
			max: this.max,
			vertical: this.#isVertical(),
			cfg: MARK_CFG,
			// Stack: fill < dots < thumbs. Insert before the front-most
			// thumb host (orderThumbsForOrientation may swap min and max).
			insertDot: (track, dot) => {
				const firstThumbHost = track.querySelector<HTMLElement>(
					":scope > [data-neo-slider-thumb-host], :scope > [data-neo-slider-thumb]",
				);
				if (firstThumbHost) track.insertBefore(dot, firstThumbHost);
				else track.appendChild(dot);
			},
			anchorTemplate: this.#anchorTemplate,
		});
		// Tag before the next style read. Chromium recomputes style on the
		// `contenteditable` write in #syncDisabled, and a page transition on
		// ::part(anchor active) would fade the dots in from the inactive style.
		this.#syncMarkActive(this.valueMin, this.valueMax);
		this.#observeMarkLayout();
		this.#scheduleMarkLayoutSync();
	}

	#observeMarkLayout() {
		if (!this.isConnected || typeof ResizeObserver === "undefined") return;
		this.#markResizeObserver ??= new ResizeObserver(() => this.#scheduleMarkLayoutSync());
		this.#markResizeObserver.disconnect();
		this.#markResizeObserver.observe(this);
		if (!this.#marksEl) return;
		for (const label of this.#marksEl.querySelectorAll<HTMLElement>(":scope > [data-neo-slider-mark-label]")) {
			this.#markResizeObserver.observe(label);
		}
	}

	#scheduleMarkLayoutSync() {
		if (!this.isConnected || this.#markLayoutFrame !== null) return;
		this.#markLayoutFrame = window.requestAnimationFrame(() => {
			this.#markLayoutFrame = null;
			if (!this.isConnected) return;
			measureMarkLabelOverlaps(this.#marksEl, MARK_CFG, this.#isVertical());
			this.#syncActiveMarkLabelVisibility();
		});
	}

	#syncActiveMarkLabelVisibility() {
		const preferLowest =
			this.#dragWhich === "min" || this.#minThumbFocused() || this.#thumbMinEl?.matches(":hover") === true;
		syncMarkLabelVisibility(this.#marksEl, MARK_CFG, "extremes", {
			extreme: preferLowest ? "lowest" : "highest",
			range: { min: this.valueMin, max: this.valueMax },
		});
	}

	// Toggle [data-neo-active] on anchors/labels inside [lo, hi].
	// Symmetric with neo-slider's `<= value` rule (which collapses to
	// "below the value" because that slider's fill starts at min).
	#syncMarkActive(lo: number, hi: number) {
		if (!this.#trackEl || !this.#marksEl) return;
		// The active set is the marks in [lo, hi]; it changes only when lo or hi
		// crosses a mark. (belowLo, atOrBelowHi) are the band's boundary indices
		// into the sorted marks, and an unchanged pair means an unchanged set.
		// Skipping the querySelectorAll sweep then keeps a drag between marks
		// free of mark work. NaN (set on re-render) forces the first sync.
		let belowLo = 0;
		let atOrBelowHi = 0;
		for (const m of this.#marks) {
			if (m.value < lo) belowLo++;
			if (m.value <= hi) atOrBelowHi++;
		}
		if (belowLo === this.#lastActiveBelowLo && atOrBelowHi === this.#lastActiveAtOrBelowHi) return;
		this.#lastActiveBelowLo = belowLo;
		this.#lastActiveAtOrBelowHi = atOrBelowHi;
		const flip = (el: Element) => {
			const raw = el.getAttribute("data-neo-mark-value");
			if (raw === null) return;
			const mv = Number(raw);
			if (!Number.isFinite(mv)) return;
			const active = mv >= lo && mv <= hi;
			if (active) el.setAttribute("data-neo-active", "");
			else el.removeAttribute("data-neo-active");
			// Mirror the active state into the dot's `part` list so page CSS
			// can target it via `host::part(anchor active)`.
			if (MARK_CFG.anchorPart && el.hasAttribute(MARK_CFG.anchorAttr)) {
				el.setAttribute("part", active ? `${MARK_CFG.anchorPart} active` : MARK_CFG.anchorPart);
			}
		};
		this.#trackEl.querySelectorAll(":scope > [data-neo-slider-anchor]").forEach(flip);
		this.#marksEl.querySelectorAll(":scope > [data-neo-slider-mark-label]").forEach(flip);
		this.#syncActiveMarkLabelVisibility();
	}

	#makeValueField(side: Side): HTMLElement {
		const el = part(document.createElement("span"), `value-${side}`);
		el.setAttribute("data-neo-slider-value", "");
		el.setAttribute(`data-neo-slider-value-${side}`, "");
		el.setAttribute("contenteditable", "plaintext-only");
		el.setAttribute("inputmode", "decimal");
		el.setAttribute("spellcheck", "false");
		el.setAttribute("autocapitalize", "off");
		el.setAttribute("autocorrect", "off");
		el.setAttribute("role", "spinbutton");
		el.setAttribute("tabindex", "0");
		el.addEventListener("beforeinput", (e: Event) => this.#onValueBeforeInput(e as InputEvent, side));
		el.addEventListener("keydown", (e: Event) => this.#onValueKeyDown(e as KeyboardEvent, side));
		el.addEventListener("blur", () => this.#onValueBlur(side));
		el.addEventListener("focus", () => this.#onValueFocus(side));
		return el;
	}

	#makeThumb(side: Side): HTMLElement {
		const el = part(document.createElement("div"), `thumb-${side}`);
		el.setAttribute("data-neo-slider-thumb", "");
		el.setAttribute(`data-neo-slider-thumb-${side}`, "");
		el.setAttribute("role", "slider");
		el.setAttribute("tabindex", "0");
		if (this.#thumbTemplate) el.appendChild(this.#thumbTemplate.cloneNode(true));
		el.addEventListener("keydown", (e: Event) => this.#onThumbKeyDown(e as KeyboardEvent, side));
		el.addEventListener("transitionend", this.#onThumbTransitionEnd);
		if (side === "min") {
			el.addEventListener("pointerenter", this.#onMinThumbHoverChange);
			el.addEventListener("pointerleave", this.#onMinThumbHoverChange);
		}
		return el;
	}

	#onMinThumbHoverChange = () => {
		this.#syncActiveMarkLabelVisibility();
	};

	// Build a [data-neo-tooltip-host] wrapping the thumb and its controller.
	// Both are returned so #render assigns the fields where the control-flow
	// analysis can see it (the caller wires connect()).
	#wrapTooltip(thumb: HTMLElement, initialValue: number): { host: HTMLElement; ctrl: TooltipController } {
		const tip = document.createElement("div");
		tip.setAttribute("data-neo-tooltip-host", "");
		tip.setAttribute("placement", "top");
		tip.setAttribute("hover-open-delay", "0");
		tip.setAttribute("data-neo-slider-thumb-host", "");
		tip.setAttribute("text", formatNumber(initialValue, this.step));
		tip.appendChild(thumb);
		return { host: tip, ctrl: new TooltipController(tip) };
	}

	#rebuild() {
		this.#stopTooltipTracking();
		this.#rendered = false;
		this.#render();
		this.#syncAll();
	}

	#syncAll() {
		this.#syncLabel();
		this.#syncUnit();
		this.#syncValueVisibility();
		this.#syncHeaderVisibility();
		this.#syncEasing();
		this.#syncDisabled();
		this.#syncAriaMeta();
		this.#syncValues();
		this.#releaseRenderTransitionSuppression();
	}

	#releaseRenderTransitionSuppression() {
		if (!this.#internals.states.has("rendering")) return;
		if (this.#renderTransitionTimer !== null) {
			window.clearTimeout(this.#renderTransitionTimer);
		}
		// Keep transitions disabled until the browser has committed the
		// freshly-rendered geometry. The grace window also covers a morph
		// followed by a same-response signal sync delivered separately.
		this.#renderTransitionTimer = window.setTimeout(() => {
			this.#renderTransitionTimer = null;
			setState(this.#internals, "rendering", false);
		}, 50);
	}

	// ARIA that depends on min/max/label/orientation, not the live values.
	// Kept out of #syncValues so a drag doesn't rewrite 12 unchanging
	// attributes each frame; the relevant attribute handlers and #syncAll call it.
	// The cross-coupled bounds (min field capped at the max thumb, and vice versa)
	// do change per value and stay in #syncValues.
	#syncAriaMeta() {
		const orientation = this.#isVertical() ? "vertical" : "horizontal";
		const min = String(this.min);
		const max = String(this.max);
		const labelText = this.getAttribute(ATTR_LABEL) || this.getAttribute("aria-label") || "";
		const minName = labelText ? `${labelText} minimum` : "Minimum";
		const maxName = labelText ? `${labelText} maximum` : "Maximum";
		if (this.#thumbMinEl) {
			this.#thumbMinEl.setAttribute("aria-orientation", orientation);
			this.#thumbMinEl.setAttribute("aria-valuemin", min);
			this.#thumbMinEl.setAttribute("aria-valuemax", max);
			this.#thumbMinEl.setAttribute("aria-label", minName);
		}
		if (this.#thumbMaxEl) {
			this.#thumbMaxEl.setAttribute("aria-orientation", orientation);
			this.#thumbMaxEl.setAttribute("aria-valuemin", min);
			this.#thumbMaxEl.setAttribute("aria-valuemax", max);
			this.#thumbMaxEl.setAttribute("aria-label", maxName);
		}
		if (this.#valueMinEl) {
			this.#valueMinEl.setAttribute("aria-valuemin", min);
			this.#valueMinEl.setAttribute("aria-label", minName);
		}
		if (this.#valueMaxEl) {
			this.#valueMaxEl.setAttribute("aria-valuemax", max);
			this.#valueMaxEl.setAttribute("aria-label", maxName);
		}
	}

	#invalidateDragRect = () => {
		// Bound for the element's lifetime; only a live drag caches a rect to refresh.
		// Skip the getBoundingClientRect (a forced layout) otherwise.
		if (this.#dragPointerId === null || !this.#trackEl) return;
		this.#dragMirrored = !this.#isVertical() && isRTL(this);
		this.#dragTrackRect = this.#trackEl.getBoundingClientRect();
	};

	#ctrlFor(side: Side): TooltipController | null {
		return side === "min" ? this.#tooltipMinCtrl : this.#tooltipMaxCtrl;
	}

	#valuePct(v: number): number {
		const span = this.max - this.min;
		return span > 0 ? ((v - this.min) / span) * 100 : 0;
	}

	// Start following the dragged thumb's tooltip. Place it once, then
	// #syncValues shifts it by the thumb's delta with no layout read.
	#beginFollowSide(side: Side) {
		this.#followSide = side;
		this.#followBasePct = this.#valuePct(side === "min" ? this.valueMin : this.valueMax);
		this.#showSide(side);
		this.#ctrlFor(side)?.beginFollow();
	}

	// Set the transition var on the shadow track (the common ancestor of
	// fill + thumbs, which inherit it), not the host. A fat morph of the bare light
	// host reconciles its attributes to the source, which has no `style`.
	// Putting it on the host would strip the transition on every morph and snap
	// instead of easing. The shadow tree is untouched by the morph.
	#syncEasing() {
		if (!this.#trackEl) return;
		const raw = this.getAttribute(ATTR_EASING);
		if (raw === null) {
			this.#trackEl.style.removeProperty("--neo-slider-thumb-transition");
			return;
		}
		const trimmed = raw.trim() || "200ms";
		// Scale the duration by --neo-duration-scale so reduced motion (the OS
		// query and the manual `data-pref-reduced-motion` toggle both zero it) makes
		// the thumb jump. The var is live, and a runtime toggle needs no re-run. A bare
		// duration gets the kit default timing function; a full pair keeps its own.
		const m = trimmed.match(/^(\d*\.?\d+(?:ms|s))\s*(.*)$/);
		const dur = m ? m[1] : "200ms";
		const fn = m?.[2].trim() ? m[2].trim() : "var(--neo-easing, ease)";
		const value = `calc(${dur} * var(--neo-duration-scale, 1)) ${fn}`;
		this.#trackEl.style.setProperty("--neo-slider-thumb-transition", value);
	}

	#syncValueVisibility() {
		if (!this.#outputEl) return;
		const hidden = boolAttr(this, ATTR_HIDE_VALUE, false);
		this.#outputEl.style.display = hidden ? "none" : "";
		for (const el of [this.#valueMinEl, this.#valueMaxEl]) {
			if (!el) continue;
			if (hidden) {
				el.setAttribute("tabindex", "-1");
				el.setAttribute("aria-hidden", "true");
			} else {
				el.removeAttribute("aria-hidden");
			}
		}
		if (!hidden) this.#syncDisabled();
	}

	#syncHeaderVisibility() {
		if (!this.#headerEl) return;
		const labelHidden = (this.getAttribute(ATTR_LABEL) ?? "") === "";
		const valueHidden = boolAttr(this, ATTR_HIDE_VALUE, false);
		this.#headerEl.style.display = labelHidden && valueHidden ? "none" : "";
	}

	#syncLabel() {
		if (!this.#labelEl) return;
		const label = this.getAttribute(ATTR_LABEL) ?? "";
		this.#labelEl.textContent = label;
		this.#labelEl.style.display = label === "" ? "none" : "";
	}

	#syncUnit() {
		if (!this.#unitEl) return;
		const unit = this.getAttribute(ATTR_UNIT) ?? "";
		this.#unitEl.textContent = unit;
		this.#unitEl.style.display = unit === "" ? "none" : "";
	}

	#syncDisabled() {
		const dis = boolAttr(this, ATTR_DISABLED, false);
		this.setAttribute("aria-disabled", String(dis));
		for (const el of [this.#valueMinEl, this.#valueMaxEl]) {
			if (!el) continue;
			el.setAttribute("contenteditable", dis ? "false" : "plaintext-only");
			el.setAttribute("tabindex", dis ? "-1" : "0");
		}
		for (const el of [this.#thumbMinEl, this.#thumbMaxEl]) {
			if (!el) continue;
			el.setAttribute("aria-disabled", String(dis));
			el.setAttribute("tabindex", dis ? "-1" : "0");
		}
	}

	#isVertical(): boolean {
		return boolAttr(this, ATTR_VERTICAL, false);
	}

	// A horizontal rail runs right to left in a right-to-left context, which
	// puts min at the right edge. A drag reads it once with the track rect,
	// which keeps style reads off the per-frame path.
	#mirrored(): boolean {
		if (this.#dragTrackRect) return this.#dragMirrored;
		return !this.#isVertical() && isRTL(this);
	}

	#syncValues() {
		const lo = this.valueMin;
		const hi = this.valueMax;
		const min = this.min;
		const max = this.max;
		const span = max - min;
		const step = this.step;
		const loFmt = formatNumber(lo, step);
		const hiFmt = formatNumber(hi, step);

		// `document.activeElement` retargets to the host because the value
		// fields live in the shadow. Read focus from the shadow root to avoid
		// stomping the user's typing.
		const active = this.shadowRoot?.activeElement;
		// In-place text update avoids orphaning a text node every drag frame.
		if (this.#valueMinEl && active !== this.#valueMinEl) setTextInPlace(this.#valueMinEl, loFmt);
		if (this.#valueMaxEl && active !== this.#valueMaxEl) setTextInPlace(this.#valueMaxEl, hiFmt);

		// Value-dependent ARIA only; the static rest (orientation, min/max, label)
		// is in #syncAriaMeta. The editable spinbutton spans cross-couple their bounds.
		// The min field's max is the current max thumb and the max field's min is
		// the current min thumb, mirroring onValueBlur clamping.
		this.#thumbMinEl?.setAttribute("aria-valuenow", String(lo));
		this.#thumbMaxEl?.setAttribute("aria-valuenow", String(hi));
		if (this.#valueMinEl) {
			this.#valueMinEl.setAttribute("aria-valuemax", String(hi));
			this.#valueMinEl.setAttribute("aria-valuenow", String(lo));
		}
		if (this.#valueMaxEl) {
			this.#valueMaxEl.setAttribute("aria-valuemin", String(lo));
			this.#valueMaxEl.setAttribute("aria-valuenow", String(hi));
		}

		const loPct = span > 0 ? ((lo - min) / span) * 100 : 0;
		const hiPct = span > 0 ? ((hi - min) / span) * 100 : 100;

		if (this.#isVertical()) {
			if (this.#fillEl) {
				// Anchor bottom+top so insets position both ends of the band.
				this.#fillEl.style.left = "";
				this.#fillEl.style.right = "";
				this.#fillEl.style.width = "";
				this.#fillEl.style.bottom = `${loPct}%`;
				this.#fillEl.style.top = `${100 - hiPct}%`;
				this.#fillEl.style.height = "";
			}
			if (this.#thumbMinEl) {
				this.#thumbMinEl.style.left = "";
				this.#thumbMinEl.style.bottom = `${loPct}%`;
			}
			if (this.#thumbMaxEl) {
				this.#thumbMaxEl.style.left = "";
				this.#thumbMaxEl.style.bottom = `${hiPct}%`;
			}
		} else {
			// Screen percentages from the left edge.
			const mirror = this.#mirrored();
			const loX = mirror ? 100 - loPct : loPct;
			const hiX = mirror ? 100 - hiPct : hiPct;
			if (this.#fillEl) {
				this.#fillEl.style.top = "";
				this.#fillEl.style.bottom = "";
				this.#fillEl.style.height = "";
				this.#fillEl.style.left = `${Math.min(loX, hiX)}%`;
				this.#fillEl.style.right = `${100 - Math.max(loX, hiX)}%`;
				this.#fillEl.style.width = "";
			}
			if (this.#thumbMinEl) {
				this.#thumbMinEl.style.bottom = "";
				this.#thumbMinEl.style.left = `${loX}%`;
			}
			if (this.#thumbMaxEl) {
				this.#thumbMaxEl.style.bottom = "";
				this.#thumbMaxEl.style.left = `${hiX}%`;
			}
		}

		if (this.#dragStarted && this.#dragTrackRect && this.#followSide) {
			// Follow only the dragged thumb's tooltip by shifting it along the
			// drag axis from the drag-start baseline. This skips getBoundingClientRect
			// and its forced reflow per frame. The other thumb is static.
			const side = this.#followSide;
			const ctrl = this.#ctrlFor(side);
			ctrl?.setText(side === "min" ? loFmt : hiFmt);
			const move = (this.#valuePct(side === "min" ? lo : hi) - this.#followBasePct) / 100;
			if (this.#isVertical()) ctrl?.nudge(0, -move * this.#dragTrackRect.height);
			else ctrl?.nudge((this.#mirrored() ? -move : move) * this.#dragTrackRect.width, 0);
		} else {
			if (this.#tooltipMinCtrl) {
				this.#tooltipMinCtrl.setText(loFmt);
				this.#tooltipMinCtrl.reposition();
			}
			if (this.#tooltipMaxCtrl) {
				this.#tooltipMaxCtrl.setText(hiFmt);
				this.#tooltipMaxCtrl.reposition();
			}
			this.#trackTooltipWhileThumbsMove();
		}

		this.#syncMarkActive(lo, hi);
	}

	#trackTooltipWhileThumbsMove() {
		if (!this.hasAttribute(ATTR_EASING)) return;
		if (this.#internals.states.has("dragging") || this.#internals.states.has("rendering")) return;
		const hasOpenTooltip = this.#tooltipMinEl?.hasAttribute("open") || this.#tooltipMaxEl?.hasAttribute("open");
		if (!hasOpenTooltip) return;
		if (this.#tooltipTrackFrame !== null) return;
		this.#tooltipTrackStartedAt = performance.now();
		const tick = () => {
			this.#tooltipTrackFrame = null;
			const minOpen = this.#tooltipMinEl?.hasAttribute("open");
			const maxOpen = this.#tooltipMaxEl?.hasAttribute("open");
			if (!minOpen && !maxOpen) return;
			if (minOpen) this.#tooltipMinCtrl?.reposition();
			if (maxOpen) this.#tooltipMaxCtrl?.reposition();
			if (performance.now() - this.#tooltipTrackStartedAt > 2000) return;
			this.#tooltipTrackFrame = window.requestAnimationFrame(tick);
		};
		this.#tooltipTrackFrame = window.requestAnimationFrame(tick);
	}

	#stopTooltipTracking() {
		if (this.#tooltipTrackFrame === null) return;
		window.cancelAnimationFrame(this.#tooltipTrackFrame);
		this.#tooltipTrackFrame = null;
	}

	#onThumbTransitionEnd = (e: TransitionEvent) => {
		if (e.propertyName !== (this.#isVertical() ? "bottom" : "left")) return;
		this.#tooltipMinCtrl?.reposition();
		this.#tooltipMaxCtrl?.reposition();
		this.#stopTooltipTracking();
	};

	#clamp(v: number, lo: number, hi: number): number {
		if (!Number.isFinite(v)) return lo;
		return Math.min(hi, Math.max(lo, v));
	}

	// Clamp to [lo, hi] and snap to the step grid anchored at the
	// global min (not lo), which gives both thumbs aligned ticks
	// regardless of which bound is supplied. Then trim FP debris.
	#clampSnap(v: number, lo: number, hi: number): number {
		if (!Number.isFinite(v)) return lo;
		return snapToGrid(v, this.min, this.step, lo, hi, this.#stops());
	}

	#stepFrom(v: number, dir: 1 | -1): number {
		return stepOnGrid(v, dir, this.min, this.step, this.min, this.max, this.#stops());
	}

	// Static marks are decorative and add no stops to the step grid.
	#stops(): readonly MarkSpec[] {
		return boolAttr(this, ATTR_STATIC_MARKS, false) ? [] : this.#marks;
	}

	#commit(side: Side, v: number, kind: "input" | "change", opts: { snap?: boolean } = {}): Side {
		const beforeLo = this.valueMin;
		const beforeHi = this.valueMax;
		let nextLo = beforeLo;
		let nextHi = beforeHi;
		let nextSide = side;
		const snap = opts.snap !== false;
		const proposed = snap ? this.#clampSnap(v, this.min, this.max) : this.#clamp(v, this.min, this.max);

		if (side === "min") {
			if (proposed <= beforeHi) {
				nextLo = proposed;
			} else {
				nextLo = beforeHi;
				nextHi = proposed;
				nextSide = "max";
			}
		} else {
			if (proposed >= beforeLo) {
				nextHi = proposed;
			} else {
				nextLo = proposed;
				nextHi = beforeLo;
				nextSide = "min";
			}
		}

		const changed = nextLo !== beforeLo || nextHi !== beforeHi;
		if (!changed) {
			// No value change, but typed text may diverge from the committed
			// value (e.g. "9" with min=10). Re-sync. Emit nothing, like a
			// native input that fires only on an actual change.
			this.#syncValues();
			return nextSide;
		}
		// nextLo/nextHi are already ordered; store the sorted pair.
		this.#valueMinIntent = nextLo;
		this.#valueMaxIntent = nextHi;
		// Defer attribute reflection during a drag (a light-DOM `value-*` write
		// restyles any page :has() scope keyed on it); a committed change
		// settles it, and #endDrag settles the deferred value.
		if (!this.#dragStarted || kind === "change") this.#reflectValues();
		this.#syncValues();
		this.#emit(kind, nextLo, nextHi);
		return nextSide;
	}

	// `input` is the live mid-drag value; `change` is the committed value
	// (drag end, mark click, keyboard, field edit).
	#emit(kind: "input" | "change", min: number, max: number) {
		this.dispatchEvent(
			new CustomEvent(kind === "change" ? "neo-slider-range-change" : "neo-slider-range-input", {
				bubbles: true,
				detail: { min, max },
			}),
		);
	}

	#allowsNegative(): boolean {
		return this.min < 0;
	}

	#allowsDecimal(): boolean {
		return this.step % 1 !== 0;
	}

	#onValueFocus = (side: Side) => {
		const el = side === "min" ? this.#valueMinEl : this.#valueMaxEl;
		if (!el) return;
		const r = document.createRange();
		r.selectNodeContents(el);
		const sel = window.getSelection();
		sel?.removeAllRanges();
		sel?.addRange(r);
	};

	#onValueBeforeInput = (e: InputEvent, side: Side) => {
		if (boolAttr(this, ATTR_DISABLED, false)) {
			e.preventDefault();
			return;
		}
		if (e.inputType.startsWith("delete")) return;
		const data = e.data ?? "";
		if (data === "") return;
		if (!this.#isAllowedRun(data)) {
			e.preventDefault();
			return;
		}
		const el = side === "min" ? this.#valueMinEl : this.#valueMaxEl;
		if (!el) return;
		const next = projectInsertion(el, data);
		if (!this.#isPartialNumber(next)) e.preventDefault();
	};

	#isAllowedRun(s: string): boolean {
		for (const ch of s) {
			if (ch >= "0" && ch <= "9") continue;
			if (ch === "-" && this.#allowsNegative()) continue;
			if (ch === "." && this.#allowsDecimal()) continue;
			return false;
		}
		return true;
	}

	#isPartialNumber(s: string): boolean {
		if (s === "" || s === "-" || s === "." || s === "-.") return true;
		const re = this.#allowsNegative()
			? this.#allowsDecimal()
				? /^-?\d*\.?\d*$/
				: /^-?\d*$/
			: this.#allowsDecimal()
				? /^\d*\.?\d*$/
				: /^\d*$/;
		return re.test(s);
	}

	#onValueKeyDown = (e: KeyboardEvent, side: Side) => {
		if (boolAttr(this, ATTR_DISABLED, false)) return;
		const el = side === "min" ? this.#valueMinEl : this.#valueMaxEl;
		if (e.key === "Enter") {
			e.preventDefault();
			el?.blur();
		} else if (e.key === "Escape") {
			e.preventDefault();
			const v = side === "min" ? this.valueMin : this.valueMax;
			if (el) el.textContent = formatNumber(v, this.step);
			el?.blur();
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			const cur = side === "min" ? this.valueMin : this.valueMax;
			const next = e.shiftKey ? cur + this.step * 10 : this.#stepFrom(cur, 1);
			const nextSide = this.#commit(side, next, "change");
			if (nextSide !== side) this.#focusValue(nextSide);
			this.#refreshValueText(nextSide);
		} else if (e.key === "ArrowDown") {
			e.preventDefault();
			const cur = side === "min" ? this.valueMin : this.valueMax;
			const next = e.shiftKey ? cur - this.step * 10 : this.#stepFrom(cur, -1);
			const nextSide = this.#commit(side, next, "change");
			if (nextSide !== side) this.#focusValue(nextSide);
			this.#refreshValueText(nextSide);
		}
	};

	#focusValue(side: Side) {
		const el = side === "min" ? this.#valueMinEl : this.#valueMaxEl;
		el?.focus();
	}

	#refreshValueText(side: Side) {
		const el = side === "min" ? this.#valueMinEl : this.#valueMaxEl;
		if (!el) return;
		const v = side === "min" ? this.valueMin : this.valueMax;
		el.textContent = formatNumber(v, this.step);
		const r = document.createRange();
		r.selectNodeContents(el);
		r.collapse(false);
		const sel = window.getSelection();
		sel?.removeAllRanges();
		sel?.addRange(r);
	}

	#onValueBlur = (side: Side) => {
		const el = side === "min" ? this.#valueMinEl : this.#valueMaxEl;
		const raw = (el?.textContent ?? "").trim();
		const parsed = Number(raw);
		if (raw === "" || !Number.isFinite(parsed)) {
			const v = side === "min" ? this.valueMin : this.valueMax;
			if (el) el.textContent = formatNumber(v, this.step);
			return;
		}
		this.#commit(side, parsed, "change");
	};

	#onThumbKeyDown = (e: KeyboardEvent, side: Side) => {
		if (boolAttr(this, ATTR_DISABLED, false)) return;
		const cur = side === "min" ? this.valueMin : this.valueMax;
		const big = this.step * 10;
		let next: number | null = null;
		switch (this.#isVertical() ? e.key : logicalArrow(this, e.key)) {
			case "ArrowLeft":
			case "ArrowDown":
				next = this.#stepFrom(cur, -1);
				break;
			case "ArrowRight":
			case "ArrowUp":
				next = this.#stepFrom(cur, 1);
				break;
			case "PageDown":
				next = cur - big;
				break;
			case "PageUp":
				next = cur + big;
				break;
			case "Home":
				next = this.min;
				break;
			case "End":
				next = this.max;
				break;
		}
		if (next !== null) {
			e.preventDefault();
			const nextSide = this.#commit(side, next, "change");
			// Focus opens the bubble only when it is :focus-visible. After a
			// pointer press closed it, a key still shows the value.
			this.#activateSide(nextSide);
		}
	};

	#activateSide(side: Side) {
		const thumb = side === "min" ? this.#thumbMinEl : this.#thumbMaxEl;
		thumb?.focus();
		this.#showSide(side);
	}

	// A press focuses the thumb from script, which Chrome and WebKit count as
	// :focus-visible, and `focus({ focusVisible: false })` keeps the ring off
	// after a later key in Chrome. `pointer-focus` hides the ring from the
	// press until a key press. Focus leaving the host fires focusout here,
	// and a move between its shadow elements, as in a crossing drag, doesn't.
	#clearPointerFocus = () => {
		setState(this.#internals, "pointer-focus", false);
	};

	// Focus `side` and hold its bubble open for the press. A crossing drag
	// hands the press to the other thumb, which ends the old thumb's hold.
	#pressSide(side: Side) {
		const thumb = side === "min" ? this.#thumbMinEl : this.#thumbMaxEl;
		setState(this.#internals, "pointer-focus", true);
		thumb?.focus();
		this.#ctrlFor(side === "min" ? "max" : "min")?.release();
		this.#ctrlFor(side)?.hold();
	}

	#showSide(side: Side) {
		const ctrl = side === "min" ? this.#tooltipMinCtrl : this.#tooltipMaxCtrl;
		ctrl?.show();
	}

	// Press on a thumb forces that thumb; otherwise pick the closer one in value-space.
	// Clicks below value-min always pick low; above value-max always pick high.
	#pickThumb(target: EventTarget | null, valueAtClick: number): Side {
		const t = target as Element | null;
		if (t?.closest("[data-neo-slider-thumb-min]")) return "min";
		if (t?.closest("[data-neo-slider-thumb-max]")) return "max";
		if (valueAtClick <= this.valueMin) return "min";
		if (valueAtClick >= this.valueMax) return "max";
		const dLo = Math.abs(valueAtClick - this.valueMin);
		const dHi = Math.abs(valueAtClick - this.valueMax);
		return dLo <= dHi ? "min" : "max";
	}

	// Value of the anchor dot a press starts on. The press commits it, not a `click`
	// handler, because the track's pointer capture retargets the `click` at the track.
	#pressedAnchorValue(target: EventTarget | null): number | null {
		if (boolAttr(this, ATTR_STATIC_MARKS, false)) return null;
		const anchor = (target as Element | null)?.closest("[data-neo-slider-anchor]");
		if (!anchor || !this.#trackEl?.contains(anchor)) return null;
		return readMarkValue(anchor);
	}

	#onTrackMarkPointerMove = (e: PointerEvent) => {
		// While a pointer is down (drag or click) the mark-hover highlight is
		// irrelevant; skip it so the per-mark getBoundingClientRect scan doesn't
		// force a layout flush on every drag move.
		if (this.#dragPointerId !== null) return;
		const value = markValueNearPointer(this.#trackEl, MARK_CFG, this.#isVertical(), e.clientX, e.clientY);
		syncHoveredMarkLabel(this.#marksEl, MARK_CFG, value);
	};

	#onTrackMarkPointerLeave = () => {
		syncHoveredMarkLabel(this.#marksEl, MARK_CFG, null);
	};

	#onMarkLabelPointerMove = (e: PointerEvent) => {
		const target = (e.target as Element | null)?.closest("[data-neo-slider-mark-label]");
		const value = target && this.#marksEl?.contains(target) ? target.getAttribute("data-neo-mark-value") : null;
		syncHoveredMarkLabel(this.#marksEl, MARK_CFG, value);
	};

	#onMarkLabelPointerLeave = () => {
		syncHoveredMarkLabel(this.#marksEl, MARK_CFG, null);
	};

	#onMarkLabelClick = (e: MouseEvent) => {
		if (boolAttr(this, ATTR_DISABLED, false)) return;
		if (boolAttr(this, ATTR_STATIC_MARKS, false)) return;
		const target = (e.target as Element | null)?.closest("[data-neo-slider-mark-label]");
		if (!target || !this.#marksEl?.contains(target)) return;
		const v = readMarkValue(target);
		if (v === null) return;
		const side = this.#pickThumb(null, v);
		this.#commit(side, v, "change", { snap: false });
	};

	#onTrackPointerDown = (e: PointerEvent) => {
		if (boolAttr(this, ATTR_DISABLED, false)) return;
		if (e.button !== 0) return;
		if (!this.#trackEl) return;
		// Don't hijack presses inside the contenteditable value field. The
		// user intends text editing there, not scrubbing.
		if ((e.target as Element | null)?.closest("[data-neo-slider-value]")) return;
		e.preventDefault();
		// Cache the track rect for the whole drag (see #valueAtPointer); set it
		// before the first #valueAtPointer call.
		this.#dragMirrored = !this.#isVertical() && isRTL(this);
		this.#dragTrackRect = this.#trackEl.getBoundingClientRect();
		// An anchor commits verbatim. A press near the dot's edge can sit nearer
		// to a grid point than to the mark, and snapping would land there.
		const anchor = this.#pressedAnchorValue(e.target);
		const valueAtClick = anchor ?? this.#valueAtPointer(e.clientX, e.clientY);
		const which = this.#pickThumb(e.target, valueAtClick);
		this.#dragWhich = which;
		this.#pressSide(which);
		try {
			this.#trackEl.setPointerCapture(e.pointerId);
		} catch {
			// Best-effort; pointermove still works without capture.
		}
		this.#dragPointerId = e.pointerId;
		this.#dragStartX = e.clientX;
		this.#dragStartY = e.clientY;
		this.#dragStartMin = this.valueMin;
		this.#dragStartMax = this.valueMax;
		this.#dragStarted = false;
		// Drag pointer listeners are bound once in #render; setting #dragPointerId
		// arms them. Scroll/resize rect-invalidators are bound for the element's
		// lifetime (see connectedCallback). Nothing is attached here.
		const nextSide = this.#commit(which, valueAtClick, "input", { snap: anchor === null });
		if (nextSide !== which) {
			this.#dragWhich = nextSide;
			this.#pressSide(nextSide);
		}
	};

	#onTrackPointerMove = (e: PointerEvent) => {
		if (e.pointerId !== this.#dragPointerId) return;
		if (this.#dragWhich === null) return;
		if ((e.buttons & 1) === 0) {
			this.#endDrag();
			return;
		}
		if (!this.#dragStarted) {
			const delta = this.#isVertical()
				? Math.abs(e.clientY - this.#dragStartY)
				: Math.abs(e.clientX - this.#dragStartX);
			if (delta < 4) return;
			this.#dragStarted = true;
			setState(this.#internals, "dragging", true);
			// Place the dragged tooltip once; #syncValues then follows it.
			this.#beginFollowSide(this.#dragWhich);
		}
		const nextSide = this.#commit(this.#dragWhich, this.#valueAtPointer(e.clientX, e.clientY), "input");
		if (nextSide !== this.#dragWhich) {
			// Thumbs crossed. Settle the old tooltip and re-baseline the follow
			// onto the thumb that now carries the drag.
			this.#ctrlFor(this.#dragWhich)?.endFollow();
			this.#dragWhich = nextSide;
			this.#pressSide(nextSide);
			if (this.#dragStarted) this.#beginFollowSide(nextSide);
		}
	};

	#onTrackPointerUp = (e: PointerEvent) => {
		if (e.pointerId !== this.#dragPointerId) return;
		// Under the drag threshold the pointerdown value stands, as it does on
		// pointermove. Re-reading the pointer would step-snap a pressed anchor.
		if (this.#dragWhich !== null && this.#dragStarted) {
			this.#dragWhich = this.#commit(this.#dragWhich, this.#valueAtPointer(e.clientX, e.clientY), "input");
		}
		this.#endDrag();
	};

	#onTrackPointerCancel = (e: PointerEvent) => {
		if (e.pointerId !== this.#dragPointerId) return;
		this.#endDrag();
	};

	#onTrackLostPointerCapture = (e: PointerEvent) => {
		if (e.pointerId !== this.#dragPointerId) return;
		this.#endDrag();
	};

	#endDrag() {
		if (this.#dragPointerId === null) return;
		try {
			if (this.#trackEl?.hasPointerCapture(this.#dragPointerId)) {
				this.#trackEl.releasePointerCapture(this.#dragPointerId);
			}
		} catch {
			// May already have been released by the platform.
		}
		// Listeners stay bound (see #render / connectedCallback);
		// clearing the pointer id disarms them.
		this.#dragPointerId = null;
		this.#dragWhich = null;
		this.#dragStarted = false;
		this.#dragTrackRect = null;
		this.#followSide = null;
		// Reflect the value deferred during the drag now the flag is clear.
		this.#reflectValues();
		setState(this.#internals, "dragging", false);
		this.#tooltipMinCtrl?.release();
		this.#tooltipMaxCtrl?.release();
		// The release point is the last move point, which already committed as input.
		// Compare against the pointerdown values instead, as a native range input does.
		if (this.valueMin !== this.#dragStartMin || this.valueMax !== this.#dragStartMax) {
			this.#emit("change", this.valueMin, this.valueMax);
		}
	}

	#valueAtPointer(clientX: number, clientY: number): number {
		if (!this.#trackEl) return this.min;
		// Reuse the drag-start rect (refreshed on scroll/resize) so a moving
		// pointer doesn't force a layout flush every frame.
		const rect = this.#dragTrackRect ?? this.#trackEl.getBoundingClientRect();
		const vertical = this.#isVertical();
		const spanPx = vertical ? rect.height : rect.width;
		if (spanPx <= 0) return this.min;
		let t = (clientX - rect.left) / spanPx;
		if (vertical) t = (rect.bottom - clientY) / spanPx;
		else if (this.#mirrored()) t = (rect.right - clientX) / spanPx;
		const clamped = Math.min(1, Math.max(0, t));
		return this.min + clamped * (this.max - this.min);
	}
}

// Tag a shadow element with a `part` name so page CSS can style it through
// the shadow boundary via neo-slider-range::part(<name>).
function part<E extends Element>(el: E, name: string): E {
	el.setAttribute("part", name);
	return el;
}

// Read `data-neo-mark-value`; returns null for missing/unparseable
// so click handlers can bail cleanly.
function readMarkValue(el: Element): number | null {
	const raw = el.getAttribute("data-neo-mark-value");
	if (raw === null) return null;
	const v = Number(raw);
	return Number.isFinite(v) ? v : null;
}

function formatNumber(v: number, step: number): string {
	return v.toFixed(decimalDigits(step));
}

function projectInsertion(el: HTMLElement, insert: string): string {
	const text = el.textContent ?? "";
	const sel = window.getSelection();
	if (!sel || sel.rangeCount === 0) return text + insert;
	const r = sel.getRangeAt(0);
	if (!el.contains(r.startContainer) && el !== r.startContainer) {
		return text + insert;
	}
	const start = textOffset(el, r.startContainer, r.startOffset);
	const end = textOffset(el, r.endContainer, r.endOffset);
	return text.slice(0, start) + insert + text.slice(end);
}

function textOffset(root: HTMLElement, node: Node, offset: number): number {
	if (node === root) {
		let n = 0;
		for (let i = 0; i < offset && i < root.childNodes.length; i++) {
			n += root.childNodes[i].textContent?.length ?? 0;
		}
		return n;
	}
	let n = 0;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	while (walker.nextNode()) {
		const t = walker.currentNode as Text;
		if (t === node) return n + offset;
		n += t.textContent?.length ?? 0;
	}
	return n;
}

if (!customElements.get("neo-slider-range")) {
	customElements.define("neo-slider-range", NeoSliderRange);
}
