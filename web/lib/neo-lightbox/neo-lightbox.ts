import { setAriaRef } from "../aria-ref";
import { boolAttr, openCommand } from "../command";
import { retryWhileParsing, stillParsing } from "../document-parsing";
import { takeEscape } from "../native-dialog";
import { observeManagedAttrs, setAttrIfChanged } from "../neo-morph-resilient";
import { deepActiveElement, eventEnters } from "../shadow-utils";

const TRIGGER_ATTRS = ["aria-haspopup", "aria-controls", "aria-expanded", "role", "tabindex"];

const SCROLLABLE = /^(auto|scroll|overlay)$/;

// The keys whose default action scrolls down (1) or up (-1).
const SCROLL_KEYS = new Map([
	["ArrowDown", 1],
	["PageDown", 1],
	["End", 1],
	[" ", 1],
	["ArrowUp", -1],
	["PageUp", -1],
	["Home", -1],
]);

// An open screen-scope lightbox. The module keeps them in open order and
// routes page-wide input to the top one: Escape, focus that leaves it, and
// the scroll lock. The top layer inerts clicks on the page behind but not
// scrolling by wheel, touch or key, and a CSS overflow lock reflows sticky
// elements. Blocking the scroll input reflows nothing.
interface ScreenLayer {
	host: NeoLightbox;
	surface: HTMLElement;
	// Opened by hover: the page behind stays usable, which leaves out the
	// scroll lock and the focus guard.
	peek: boolean;
	focusIn(): void;
}

const layers: ScreenLayer[] = [];
let lastTouch: { x: number; y: number } | null = null;

function topModal(): ScreenLayer | undefined {
	for (let i = layers.length - 1; i >= 0; i--) {
		if (!layers[i].peek) return layers[i];
	}
	return undefined;
}

function addLayer(l: ScreenLayer): void {
	if (layers.includes(l)) return;
	layers.push(l);
	if (layers.length > 1) return;
	document.addEventListener("keydown", onDocKeyDown);
	document.addEventListener("focusin", onDocFocusIn, true);
	document.addEventListener("wheel", onScrollInput, { capture: true, passive: false });
	document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
	document.addEventListener("touchmove", onScrollInput, { capture: true, passive: false });
}

function removeLayer(l: ScreenLayer): void {
	const i = layers.indexOf(l);
	if (i < 0) return;
	layers.splice(i, 1);
	if (layers.length > 0) return;
	document.removeEventListener("keydown", onDocKeyDown);
	document.removeEventListener("focusin", onDocFocusIn, true);
	document.removeEventListener("wheel", onScrollInput, { capture: true });
	document.removeEventListener("touchstart", onTouchStart, { capture: true });
	document.removeEventListener("touchmove", onScrollInput, { capture: true });
	lastTouch = null;
}

// Escape from outside any lightbox, as on a peek or after an open on page
// load, closes the top one. A press inside a lightbox reaches its host first,
// which takes the key.
function onDocKeyDown(e: KeyboardEvent): void {
	if (e.key !== "Escape") {
		onScrollKey(e);
		return;
	}
	const top = layers.at(-1);
	if (top && boolAttr(top.host, "dismissible", true) && takeEscape(e)) top.host.hide();
}

// WebKit scrolls the page behind on a scroll key pressed on a control in the
// surface. Keys that edit, press or play the focused element keep their
// action, and so do shortcuts.
function onScrollKey(e: KeyboardEvent): void {
	const top = topModal();
	let dy = SCROLL_KEYS.get(e.key);
	if (!top || !dy || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
	const t = e.composedPath()[0];
	if (
		t instanceof HTMLInputElement ||
		t instanceof HTMLTextAreaElement ||
		t instanceof HTMLSelectElement ||
		t instanceof HTMLMediaElement ||
		(t instanceof HTMLElement && t.isContentEditable)
	) {
		return;
	}
	if (e.key === " ") {
		if (t instanceof HTMLButtonElement || (t instanceof HTMLElement && t.localName === "summary")) return;
		if (e.shiftKey) dy = -1;
	}
	if (!scrollsInside(e, top.surface, 0, dy)) e.preventDefault();
}

// The Tab trap keeps the light-DOM focus order inside. This catches the rest,
// such as Tab out of a slotted component's shadow root or a script focusing
// the page behind.
function onDocFocusIn(e: FocusEvent): void {
	const top = topModal();
	if (top && !eventEnters(e, top.surface)) top.focusIn();
}

function onTouchStart(e: TouchEvent): void {
	const t = e.touches[0];
	lastTouch = t ? { x: t.clientX, y: t.clientY } : null;
}

function onScrollInput(e: WheelEvent | TouchEvent): void {
	const top = topModal();
	if (!top) return;
	let dx = 0;
	let dy = 0;
	if ("deltaY" in e) {
		// Ctrl+wheel is a trackpad pinch, which zooms the page.
		if (e.ctrlKey) return;
		dx = e.deltaX;
		dy = e.deltaY;
		// Windows and Linux scroll sideways on Shift+wheel.
		if (e.shiftKey && dx === 0) [dx, dy] = [dy, 0];
	} else {
		if (e.touches.length > 1) return;
		const t = e.touches[0];
		if (t && lastTouch) {
			dx = lastTouch.x - t.clientX;
			dy = lastTouch.y - t.clientY;
		}
		lastTouch = t ? { x: t.clientX, y: t.clientY } : null;
	}
	if (!scrollsInside(e, top.surface, dx, dy) && e.cancelable) e.preventDefault();
}

// Whether the input scrolls an element between its target and the surface.
// Otherwise it would chain to the page behind, also from over the surface.
function scrollsInside(e: Event, surface: HTMLElement, dx: number, dy: number): boolean {
	for (const n of e.composedPath()) {
		if (n instanceof Element && canScroll(n, dx, dy)) return true;
		if (n === surface) return false;
	}
	return false;
}

function canScroll(el: Element, dx: number, dy: number): boolean {
	if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) return false;
	const style = getComputedStyle(el);
	if (dy !== 0 && SCROLLABLE.test(style.overflowY)) {
		const max = el.scrollHeight - el.clientHeight;
		if (dy > 0 ? el.scrollTop < max - 1 : el.scrollTop > 0) return true;
	}
	return dx !== 0 && SCROLLABLE.test(style.overflowX) && el.scrollWidth > el.clientWidth;
}

// Honors the OS setting and the kit's :root[data-pref-reduced-motion].
function reducedMotion(): boolean {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-pref-reduced-motion")
	);
}

function focusLost(): boolean {
	const a = document.activeElement;
	return a === null || a === document.body;
}

// The top-left radius in px. A percentage resolves against the shorter side,
// which is what a circle (50%) needs.
function radiusPx(el: Element, w: number, h: number): number {
	const v = getComputedStyle(el).borderTopLeftRadius;
	const n = Number.parseFloat(v);
	if (!Number.isFinite(n)) return 0;
	return v.trim().endsWith("%") ? (n / 100) * Math.min(w, h) : n;
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((x, i) => x === b[i]);
}

// The Tab stops under root in flat-tree order, which takes in the open shadow
// roots of slotted components, such as the trigger of a <neo-select>.
function tabStops(root: Element): HTMLElement[] {
	const out: HTMLElement[] = [];
	const walk = (el: Element): void => {
		if (el instanceof HTMLElement && isTabStop(el)) out.push(el);
		const kids =
			el.shadowRoot?.children ?? (el instanceof HTMLSlotElement ? el.assignedElements({ flatten: true }) : el.children);
		for (const k of Array.from(kids)) walk(k);
	};
	walk(root);
	return out;
}

// A disabled-looking control is skipped, which keeps the first stop on a
// control that acts.
function isTabStop(el: HTMLElement): boolean {
	if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false;
	// tabIndex is 0 for an <a> without href, which takes no focus.
	if (el instanceof HTMLAnchorElement && !el.hasAttribute("href") && !el.hasAttribute("tabindex")) return false;
	if (el.getAttribute("aria-disabled") === "true" || el.closest("[inert]")) return false;
	return el.checkVisibility({ visibilityProperty: true });
}

// The shadow tree holds a default slot for the triggers followed by an
// overlay (backdrop + surface). The overlay is shadow-owned so the open state
// and the popover top-layer promotion survive a fat morph (which only
// reaches light DOM). The user's content lives in light DOM and is
// projected into the surface via manual slot assignment; assign()
// doesn't depend on the `slot=` attribute a morph would reconcile away.
const LIGHTBOX_SHADOW_TEMPLATE = document.createElement("template");
// Shadow CSS notes, kept out of the template string so the minifier drops
// them from the bundle. Anchored by selector:
// - [data-neo-lightbox-overlay] display: hidden until open. Author-origin
//   display beats the UA popover rule. A closed screen overlay must be
//   explicitly none, else it stays a viewport-covering fixed box that captures
//   pointer / scroll input. The :popover-open / [open] rules flip it to flex.
//   It clips the zoom, which starts at the opener's box wherever that is.
// - [data-neo-lightbox-overlay][popover]: screen scope, Popover API top layer
//   covering the viewport.
// - :host([contained]) [data-neo-lightbox-overlay]: container scope,
//   absolute fill of the positioned host, rounded like it. The overlay clips
//   instead of the host, which keeps the focus rings of the triggers whole.
// - [data-neo-lightbox-peek]: a hover-opened overlay lets the pointer through
//   to the page, which keeps the trigger hovered. Only the surface takes it.
// - [data-neo-lightbox-surface]: fills at most the overlay's content box and
//   scrolls content that is larger. Text on it sits on the dark backdrop,
//   hence the light color. opacity/transform: resting state, and the default
//   for transition="zoom" / "none", which have no CSS entry animation. Zoom
//   runs on WAAPI (#flipOpen / #flipClose); none is instant.
// - [data-neo-lightbox-overlay]:popover-open [data-neo-lightbox-backdrop]:
//   backdrop fades in for every transition mode, keyed on popover state
//   (screen) or [open] (container). The zoom reads its duration / easing from
//   this transition, which keeps it themed even when the surface has no CSS
//   transition of its own.
// - :host([transition="fade"]) [data-neo-lightbox-surface]: the centered scale
//   + opacity entry.
LIGHTBOX_SHADOW_TEMPLATE.innerHTML = `
<style>
  :host { display: inline-block; }
  :host([hidden]) { display: none; }
  :host([contained]:where(:not([contained="false"]))) {
    display: block;
    position: relative;
  }

  [data-neo-lightbox-overlay] {
    box-sizing: border-box;
    display: none;
    align-items: center;
    justify-content: center;
    padding: var(--neo-lightbox-screen-offset, 1rem);
    border: 0;
    margin: 0;
    overflow: clip;
    background: transparent;
  }

  [data-neo-lightbox-overlay][popover] {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    transition:
      display var(--neo-lightbox-enter-duration, calc(200ms * var(--neo-duration-scale, 1))) allow-discrete,
      overlay var(--neo-lightbox-enter-duration, calc(200ms * var(--neo-duration-scale, 1))) allow-discrete;
  }
  [data-neo-lightbox-overlay][popover]:popover-open {
    display: flex;
  }

  :host([contained]:where(:not([contained="false"]))) [data-neo-lightbox-overlay] {
    position: absolute;
    inset: 0;
    z-index: var(--neo-lightbox-z-index, 50);
    border-radius: inherit;
    transition: display var(--neo-lightbox-enter-duration, calc(200ms * var(--neo-duration-scale, 1))) allow-discrete;
  }
  :host([contained]:where(:not([contained="false"]))[open]) [data-neo-lightbox-overlay] {
    display: flex;
  }

  [data-neo-lightbox-peek] { pointer-events: none; }
  [data-neo-lightbox-peek] [data-neo-lightbox-surface] { pointer-events: auto; }

  [data-neo-lightbox-backdrop] {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    -webkit-backdrop-filter: blur(var(--neo-lightbox-overlay-blur, 0px));
    backdrop-filter: blur(var(--neo-lightbox-overlay-blur, 0px));
    opacity: 0;
    transition: opacity var(--neo-lightbox-enter-duration, calc(200ms * var(--neo-duration-scale, 1))) var(--neo-easing, ease-out);
  }
  @media (prefers-color-scheme: dark) {
    [data-neo-lightbox-backdrop] { background: rgba(0, 0, 0, 0.8); }
  }

  [data-neo-lightbox-surface] {
    position: relative;
    box-sizing: border-box;
    max-width: 100%;
    max-height: 100%;
    overflow: auto;
    overscroll-behavior: contain;
    color: #fff;
    opacity: 1;
    transform: none;
  }
  [data-neo-lightbox-surface]:focus { outline: none; }
  [data-neo-lightbox-surface]:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }

  [data-neo-lightbox-overlay]:popover-open [data-neo-lightbox-backdrop],
  :host([contained]:where(:not([contained="false"]))[open]) [data-neo-lightbox-backdrop] {
    opacity: 1;
  }
  @starting-style {
    [data-neo-lightbox-overlay]:popover-open [data-neo-lightbox-backdrop],
    :host([contained]:where(:not([contained="false"]))[open]) [data-neo-lightbox-backdrop] {
      opacity: 0;
    }
  }

  :host([transition="fade"]) [data-neo-lightbox-surface] {
    opacity: 0;
    transform: scale(var(--neo-lightbox-enter-scale, 0.94));
    transition:
      opacity var(--neo-lightbox-enter-duration, calc(200ms * var(--neo-duration-scale, 1))) var(--neo-easing, ease-out),
      transform var(--neo-lightbox-enter-duration, calc(200ms * var(--neo-duration-scale, 1))) var(--neo-easing, ease-out);
  }
  :host([transition="fade"]) [data-neo-lightbox-overlay]:popover-open [data-neo-lightbox-surface],
  :host([transition="fade"][contained]:where(:not([contained="false"]))[open]) [data-neo-lightbox-surface] {
    opacity: 1;
    transform: none;
  }
  @starting-style {
    :host([transition="fade"]) [data-neo-lightbox-overlay]:popover-open [data-neo-lightbox-surface],
    :host([transition="fade"][contained]:where(:not([contained="false"]))[open]) [data-neo-lightbox-surface] {
      opacity: 0;
      transform: scale(var(--neo-lightbox-enter-scale, 0.94));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    [data-neo-lightbox-backdrop],
    [data-neo-lightbox-surface] { transition: none; }
  }
</style>
<slot></slot>
<div data-neo-lightbox-overlay>
  <div data-neo-lightbox-backdrop part="backdrop"></div>
  <div data-neo-lightbox-surface part="surface" role="dialog" tabindex="-1">
    <slot name="content"></slot>
  </div>
</div>
`;

export class NeoLightbox extends HTMLElement {
	static readonly observedAttributes = ["open", "contained", "aria-label"];

	#triggers: HTMLElement[] = [];
	#triggerObservers: MutationObserver[] = [];
	#content: HTMLElement | null = null;
	#defaultSlot: HTMLSlotElement;
	#contentSlot: HTMLSlotElement;
	#overlay: HTMLElement;
	#surface: HTMLElement;
	#backdrop: HTMLElement;
	#layer: ScreenLayer;
	#childObserver: MutationObserver | null = null;
	#ready = false;
	// Zoom between the opener's box and the surface's (transition="zoom").
	// Cancelled before a new open / close.
	#flipAnim: Animation | null = null;
	// A press that started on the backdrop, which a click there needs to
	// dismiss. A text selection dragged out of the surface ends on the
	// backdrop without one.
	#pressedOutside = false;

	// Rendered open state; `open` is its reflection (see command).
	// Survives a morph strip; cleared only by a genuine dismissal.
	#openIntent = false;
	// Opened by hover and not clicked since: non-modal, and it closes when the
	// pointer leaves.
	#peek = false;
	#reflecting = false;
	#recoverScheduled = false;
	// Trigger that opened the overlay; focus returns here on close.
	#opener: HTMLElement | null = null;
	#previousFocus: Element | null = null;

	// Hover-open timers. Scheduling one cancels the other so a quick
	// re-entry can't open-then-close.
	#hoverOpenTimer: number | null = null;
	#hoverCloseTimer: number | null = null;
	#pointerAt: [number, number] | null = null;
	// A close leaves the pointer where it was, and the browser then sends a
	// trigger pointerenter at that spot without the pointer moving. Hover
	// opens again once the pointer leaves the trigger or enters elsewhere.
	#hoverHold: [number, number] | null = null;

	constructor() {
		super();
		// Manual slot assignment so projection doesn't depend on the
		// `slot=` attribute a fat morph would reconcile away; bindChildren
		// re-assigns on every connect / mutation.
		const root = this.attachShadow({ mode: "open", slotAssignment: "manual" });
		root.appendChild(LIGHTBOX_SHADOW_TEMPLATE.content.cloneNode(true));
		this.#overlay = root.querySelector<HTMLElement>("[data-neo-lightbox-overlay]")!;
		this.#surface = root.querySelector<HTMLElement>("[data-neo-lightbox-surface]")!;
		this.#backdrop = root.querySelector<HTMLElement>("[data-neo-lightbox-backdrop]")!;
		this.#defaultSlot = root.querySelector<HTMLSlotElement>("slot:not([name])")!;
		this.#contentSlot = root.querySelector<HTMLSlotElement>("slot[name='content']")!;
		this.#layer = { host: this, surface: this.#surface, peek: false, focusIn: () => this.#focusSurface() };
		this.#surface.addEventListener("pointerenter", this.#onSurfacePointerEnter);
		this.#surface.addEventListener("pointerleave", this.#onSurfacePointerLeave);
	}

	connectedCallback() {
		// On connect, an explicit open/close command is obeyed; an absent
		// one keeps prior intent (persists across reconnect / morph). A
		// close command left on the host would outlive the next open
		// (#reflectOpen skips an existing `open`). Drop it before
		// #bindChildren mirrors `open` into aria-expanded.
		const cmd = openCommand(this);
		if (cmd === "open") this.#openIntent = true;
		else if (cmd === "close") this.#openIntent = false;
		if (!this.#openIntent) this.#reflectClose();
		if (!this.#bindChildren()) {
			retryWhileParsing(this, () => {
				if (!this.#ready) this.connectedCallback();
			});
			return;
		}
		this.#applyScope();

		this.addEventListener("click", this.#onClick);
		this.addEventListener("keydown", this.#onKeyDown);
		this.addEventListener("pointermove", this.#onPointerTrack, { passive: true });
		this.addEventListener("pointerdown", this.#onPointerTrack, { passive: true });
		this.#overlay.addEventListener("pointerdown", this.#onOverlayPointerDown);
		this.#overlay.addEventListener("click", this.#onOverlayClick);
		this.#overlay.addEventListener("keydown", this.#onOverlayKeyDown);

		// Re-acquire refs after a fat morph swaps children; else our
		// listeners point at detached nodes.
		this.#childObserver = new MutationObserver(this.#onChildMutation);
		this.#childObserver.observe(this, { childList: true, subtree: true });

		this.#ready = true;
		if (this.#openIntent) {
			// Silent re-establish, because a morph rebuild must not re-fire
			// load actions wired to neo-lightbox-open.
			this.#applyOpen({ silent: true, noFocus: true });
		}
	}

	disconnectedCallback() {
		this.#ready = false;
		this.#clearHoverTimers();
		this.#unbindTriggers();
		this.removeEventListener("click", this.#onClick);
		this.removeEventListener("keydown", this.#onKeyDown);
		this.removeEventListener("pointermove", this.#onPointerTrack);
		this.removeEventListener("pointerdown", this.#onPointerTrack);
		this.#overlay.removeEventListener("pointerdown", this.#onOverlayPointerDown);
		this.#overlay.removeEventListener("click", this.#onOverlayClick);
		this.#overlay.removeEventListener("keydown", this.#onOverlayKeyDown);
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.#cancelFlip();
		// The browser hides a disconnected popover without an event, which
		// would leave the layer and its scroll lock behind.
		removeLayer(this.#layer);
		this.#content = null;
	}

	attributeChangedCallback(name: string) {
		if (!this.#ready) return;
		if (name === "aria-label") {
			this.#syncLabel();
			return;
		}
		if (name === "contained") {
			// Re-open in the new mode so the top-layer promotion matches.
			const wasOpen = this.#openIntent;
			if (wasOpen) this.#teardownPresentation();
			this.#applyScope();
			// Re-enter the presentation layer in the new mode, no event.
			if (wasOpen) this.#present();
			return;
		}
		if (name !== "open" || this.#reflecting) return;
		const cmd = openCommand(this);
		if (cmd === null) {
			// Absent (morph strip): keep state; re-assert and re-establish
			// the presentation the morph may have dropped.
			if (this.#openIntent) {
				this.#reflectOpen();
				this.#scheduleRecover();
			}
			return;
		}
		if (cmd === "open") {
			if (!this.#openIntent) this.#applyOpen();
		} else if (this.#openIntent) {
			this.#applyClose();
		} else {
			this.#reflectClose();
		}
	}

	show(trigger?: HTMLElement): void {
		if (!this.#openIntent) this.#applyOpen({ trigger });
	}

	hide(): void {
		if (this.#openIntent) this.#applyClose();
	}

	toggle(): void {
		if (this.#openIntent) this.#applyClose();
		else this.#applyOpen();
	}

	#onChildMutation = () => {
		if (!this.#bindChildren() || !this.#ready || !this.#openIntent) return;
		// Content may have been re-projected; re-establish the surface.
		this.#scheduleRecover();
	};

	// contained -> popover attribute. Screen (default) uses the Popover API
	// top layer; contained stays an in-flow overlay.
	#applyScope(): void {
		if (this.#isContainer()) {
			this.#overlay.removeAttribute("popover");
		} else {
			// "manual" so the kit owns dismissal; auto's light-dismiss would
			// race our backdrop / Esc handling.
			this.#overlay.setAttribute("popover", "manual");
		}
		this.#syncModal();
	}

	#syncModal(): void {
		this.#surface.setAttribute("aria-modal", String(!this.#isContainer() && !this.#peek));
		this.#overlay.toggleAttribute("data-neo-lightbox-peek", this.#peek);
		this.#layer.peek = this.#peek;
	}

	#isContainer(): boolean {
		return boolAttr(this, "contained", false);
	}

	// The matches under root that belong to this lightbox. A lightbox nested
	// in the content owns its own parts.
	#own(selector: string, root: ParentNode = this): HTMLElement[] {
		return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => el.closest("neo-lightbox") === this);
	}

	#bindChildren(): boolean {
		const triggers = this.#own("[data-neo-lightbox-trigger]");
		const content = this.#own("[data-neo-lightbox-content]")[0] ?? null;
		if (triggers.length === 0 || !content) {
			if ((this.#triggers.length === 0 || !this.#content) && !stillParsing()) {
				console.warn(
					"<neo-lightbox> requires at least one [data-neo-lightbox-trigger] and a [data-neo-lightbox-content] child.",
				);
			}
			return false;
		}

		if (!sameItems(triggers, this.#triggers)) {
			this.#unbindTriggers();
			this.#triggers = triggers;
			for (const t of triggers) {
				t.addEventListener("click", this.#onTriggerClick);
				t.addEventListener("keydown", this.#onTriggerKeyDown);
				t.addEventListener("pointerenter", this.#onTriggerPointerEnter);
				t.addEventListener("pointerleave", this.#onTriggerPointerLeave);
				this.#triggerObservers.push(observeManagedAttrs(t, TRIGGER_ATTRS, this.#syncTriggerAttrs));
			}
		}
		this.#content = content;
		this.#syncTriggerAttrs();
		this.#syncLabel();

		// Project content into the surface, everything else into the
		// default slot. slot.assign only takes the host's direct children;
		// route the top-level ancestor that contains the content.
		const contentTop = this.#slottable(content);
		const others = Array.from(this.children).filter((c) => c !== contentTop);
		this.#defaultSlot.assign(...others);
		this.#contentSlot.assign(contentTop);
		return true;
	}

	// The host's direct child that contains `node` (or `node` itself when
	// it is already a direct child), the node slot.assign() can project.
	#slottable(node: HTMLElement): HTMLElement {
		let el: HTMLElement = node;
		while (el.parentElement && el.parentElement !== this) {
			el = el.parentElement;
		}
		return el;
	}

	#unbindTriggers(): void {
		for (const t of this.#triggers) {
			t.removeEventListener("click", this.#onTriggerClick);
			t.removeEventListener("keydown", this.#onTriggerKeyDown);
			t.removeEventListener("pointerenter", this.#onTriggerPointerEnter);
			t.removeEventListener("pointerleave", this.#onTriggerPointerLeave);
		}
		for (const o of this.#triggerObservers) o.disconnect();
		this.#triggerObservers = [];
		this.#triggers = [];
	}

	// aria-controls names the slotted content, because no reference from the
	// light DOM reaches the surface in the shadow root.
	#syncTriggerAttrs = (): void => {
		const expanded = String(this.#openIntent);
		for (const t of this.#triggers) {
			setAttrIfChanged(t, "aria-haspopup", "dialog");
			setAriaRef(t, "aria-controls", this.#content ? [this.#content] : []);
			if (!t.hasAttribute("role")) t.setAttribute("role", "button");
			if (!t.hasAttribute("tabindex")) t.setAttribute("tabindex", "0");
			setAttrIfChanged(t, "aria-expanded", expanded);
		}
	};

	// Names the dialog after the title mark, else after the host's aria-label.
	#syncLabel(): void {
		const title = this.#content ? this.#own("[data-neo-lightbox-title]", this.#content)[0] : undefined;
		if (title) {
			setAriaRef(this.#surface, "aria-labelledby", [title]);
			this.#surface.removeAttribute("aria-label");
			return;
		}
		this.#surface.removeAttribute("aria-labelledby");
		const label = this.getAttribute("aria-label");
		if (label) this.#surface.setAttribute("aria-label", label);
		else this.#surface.removeAttribute("aria-label");
	}

	#applyOpen(opts: { trigger?: HTMLElement; silent?: boolean; noFocus?: boolean; peek?: boolean } = {}): void {
		const wasOpen = this.#openIntent;
		this.#openIntent = true;
		this.#opener = opts.trigger ?? this.#opener ?? this.#triggers[0] ?? null;
		if (!wasOpen) {
			this.#peek = !!opts.peek;
			this.#previousFocus = this.#opener ?? document.activeElement;
		}
		this.#reflectOpen();
		this.#syncTriggerAttrs();
		this.#syncModal();
		this.#cancelFlip();
		this.#present();
		// Surface is laid out now; zoom it in from the opener's box.
		if (this.#transitionMode() === "zoom" && !opts.silent) this.#flipOpen();
		if (!opts.noFocus && !this.#peek) this.#focusSurface(!!opts.silent);
		if (!wasOpen && !opts.silent) {
			this.dispatchEvent(
				new CustomEvent("neo-lightbox-open", {
					bubbles: true,
					detail: { trigger: this.#opener },
				}),
			);
		}
	}

	#applyClose(opts: { silent?: boolean } = {}): void {
		const wasOpen = this.#openIntent;
		// Focus goes back to the opener from inside the lightbox. It also does
		// when a modal lightbox lost focus to the page, as when a backdrop
		// press or a morph that replaced the focused node blurred it.
		const restoreFocus = this.#hasFocus() || (!this.#peek && focusLost());
		this.#openIntent = false;
		this.#peek = false;
		this.#hoverHold = this.#pointerAt;
		this.#clearHoverTimers();
		this.#reflectClose();
		this.#syncTriggerAttrs();
		this.#cancelFlip();
		// Surface still at its final box; shrink it back into the opener.
		if (this.#transitionMode() === "zoom" && !opts.silent) this.#flipClose();
		this.#teardownPresentation();
		const prev = this.#previousFocus;
		if (restoreFocus && prev instanceof HTMLElement && prev.isConnected) prev.focus();
		this.#previousFocus = null;
		this.#opener = null;
		if (wasOpen && !opts.silent) {
			this.dispatchEvent(new CustomEvent("neo-lightbox-close", { bubbles: true }));
		}
	}

	// A peek becomes a modal lightbox: it stops closing on hover and takes
	// focus.
	#promote(): void {
		this.#peek = false;
		this.#syncModal();
		this.#focusSurface();
	}

	// Enter the presentation layer (top-layer popover + screen layer) for
	// screen scope; container scope shows purely through the [open] CSS.
	// Idempotent; callers never pre-check the presented state.
	#present(): void {
		if (this.#isContainer()) return;
		if (this.isConnected && this.#overlay.hasAttribute("popover") && !this.#overlay.matches(":popover-open")) {
			try {
				this.#overlay.showPopover();
			} catch {
				// showPopover throws if already open or disconnected; ignore.
			}
		}
		addLayer(this.#layer);
	}

	#teardownPresentation(): void {
		removeLayer(this.#layer);
		if (this.#isContainer()) return;
		if (this.#overlay.matches(":popover-open")) {
			try {
				this.#overlay.hidePopover();
			} catch {
				// ignore
			}
		}
	}

	// FLIP: morph the surface between the opener's box and its natural place.
	// The surface is already laid out at its final position (present() ran /
	// [open] is set). The surface has no CSS entry animation in zoom mode,
	// which leaves WAAPI as the only source of motion.
	#flipOpen(): void {
		const from = this.#openerFrame();
		const duration = this.#flipDurationMs();
		if (from === null || duration === 0) return;
		this.#flipAnim = this.#animate([from, this.#surfaceFrame()], { duration });
	}

	#flipClose(): void {
		const to = this.#openerFrame();
		const duration = this.#flipDurationMs();
		if (to === null || duration === 0) return;
		// forwards: hold at the opener until the overlay finishes hiding
		// (same duration); cancelFlip clears it on the next open.
		this.#flipAnim = this.#animate([this.#surfaceFrame(), to], { duration, fill: "forwards" });
	}

	#animate(frames: Keyframe[], opts: KeyframeAnimationOptions): Animation {
		const easing = getComputedStyle(this.#backdrop).transitionTimingFunction || "ease-out";
		try {
			return this.#surface.animate(frames, { ...opts, easing });
		} catch {
			// A themed backdrop with several transitions lists several easings,
			// which animate() rejects.
			return this.#surface.animate(frames, { ...opts, easing: "ease-out" });
		}
	}

	// The surface where the opener sits: scaled by 1 factor until it covers
	// the opener's box, and clipped to that box. A scale per axis would
	// stretch content whose aspect ratio differs from the opener's.
	#openerFrame(): Keyframe | null {
		const opener = this.#opener;
		if (!opener?.isConnected) return null;
		const o = opener.getBoundingClientRect();
		const s = this.#surface.getBoundingClientRect();
		if (o.width === 0 || o.height === 0 || s.width === 0 || s.height === 0) return null;
		const k = Math.max(o.width / s.width, o.height / s.height);
		const dx = o.left + o.width / 2 - (s.left + s.width / 2);
		const dy = o.top + o.height / 2 - (s.top + s.height / 2);
		// clip-path insets apply before the transform, in surface pixels.
		const ix = (s.width - o.width / k) / 2;
		const iy = (s.height - o.height / k) / 2;
		const r = radiusPx(opener, o.width, o.height) / k;
		return {
			transform: `translate(${dx}px, ${dy}px) scale(${k})`,
			clipPath: `inset(${iy}px ${ix}px round ${r}px)`,
		};
	}

	#surfaceFrame(): Keyframe {
		const s = this.#surface.getBoundingClientRect();
		return { transform: "none", clipPath: `inset(0px round ${radiusPx(this.#surface, s.width, s.height)}px)` };
	}

	// Duration from the backdrop's live transition (the surface has none in
	// zoom mode). The zoom then follows the theme tokens and
	// --neo-duration-scale, whose 0 under reduced motion skips it.
	#flipDurationMs(): number {
		if (reducedMotion()) return 0;
		const d = Number.parseFloat(getComputedStyle(this.#backdrop).transitionDuration);
		return Number.isFinite(d) ? d * 1000 : 200;
	}

	#cancelFlip(): void {
		this.#flipAnim?.cancel();
		this.#flipAnim = null;
	}

	// Entry / exit style. Default "zoom" morphs from the opening trigger's
	// box (WAAPI); "fade" is the centered scale + opacity (CSS); "none" is
	// instant.
	#transitionMode(): "zoom" | "fade" | "none" {
		const t = this.getAttribute("transition");
		return t === "fade" || t === "none" ? t : "zoom";
	}

	// After a morph settles, re-establish an open overlay (the morph can
	// drop a popover from the top layer / strip [open]). Silent.
	#scheduleRecover(): void {
		if (this.#recoverScheduled) return;
		this.#recoverScheduled = true;
		requestAnimationFrame(() => {
			this.#recoverScheduled = false;
			if (!this.#openIntent || !this.isConnected) return;
			this.#reflectOpen();
			this.#present();
		});
	}

	#focusSurface(preventScroll = false): void {
		(this.#tabbables()[0] ?? this.#surface).focus({ preventScroll });
	}

	// Whether focus is in the content or on the surface.
	#hasFocus(): boolean {
		for (let n: Node | null = deepActiveElement(); n; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
			if (n === this.#surface || n === this.#content) return true;
		}
		return false;
	}

	// checkVisibility tells a hidden stop, which offsetParent can't: it is
	// null for slotted content in the fixed top-layer overlay.
	#tabbables(): HTMLElement[] {
		return this.#content ? tabStops(this.#content) : [];
	}

	// State -> attribute, guarded so it isn't read back as a command.
	#reflectOpen(): void {
		if (this.hasAttribute("open")) return;
		this.#reflecting = true;
		try {
			this.setAttribute("open", "");
		} finally {
			this.#reflecting = false;
		}
	}

	#reflectClose(): void {
		if (!this.hasAttribute("open")) return;
		this.#reflecting = true;
		try {
			this.removeAttribute("open");
		} finally {
			this.#reflecting = false;
		}
	}

	#isDismissible(): boolean {
		return boolAttr(this, "dismissible", true);
	}

	#isHover(): boolean {
		return boolAttr(this, "hover", false);
	}

	#onTriggerClick = (e: MouseEvent) => {
		e.preventDefault();
		this.#activate(e.currentTarget as HTMLElement);
	};

	// Enter and Space activate a trigger with no key handling of its own,
	// such as an <img tabindex="0">. Canceling the key keeps a button's own
	// activation from following.
	#onTriggerKeyDown = (e: KeyboardEvent) => {
		if (e.defaultPrevented || e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
		if (e.target !== e.currentTarget) return;
		e.preventDefault();
		this.#activate(e.currentTarget as HTMLElement);
	};

	#activate(trigger: HTMLElement): void {
		if (!this.#isHover()) {
			if (this.#openIntent) this.#applyClose();
			else this.#applyOpen({ trigger });
			return;
		}
		// Under `hover`, a click is the touch and keyboard path: it opens and
		// never closes, and it turns a peek modal.
		this.#clearHoverTimers();
		if (!this.#openIntent) this.#applyOpen({ trigger });
		else if (this.#peek) this.#promote();
	}

	#onClick = (e: MouseEvent) => {
		const close = (e.target as Element | null)?.closest("[data-neo-lightbox-close]");
		if (close && close.closest("neo-lightbox") === this) this.hide();
	};

	#onKeyDown = (e: KeyboardEvent) => {
		if (e.key !== "Escape" || !this.#openIntent || !this.#isDismissible()) return;
		if (takeEscape(e)) this.hide();
	};

	#onOverlayPointerDown = (e: PointerEvent) => {
		this.#pressedOutside = !eventEnters(e, this.#surface);
	};

	#onOverlayClick = (e: MouseEvent) => {
		const outside = this.#pressedOutside && !eventEnters(e, this.#surface);
		this.#pressedOutside = false;
		if (outside && this.#openIntent && this.#isDismissible()) this.hide();
	};

	#onOverlayKeyDown = (e: KeyboardEvent) => {
		// Trap only the modal scope, and leave a lightbox stacked on top of
		// this one to its own trap.
		if (e.key !== "Tab" || e.defaultPrevented || topModal() !== this.#layer) return;
		const f = this.#tabbables();
		if (f.length === 0) {
			e.preventDefault();
			this.#surface.focus();
			return;
		}
		const first = f[0];
		const last = f[f.length - 1];
		const active = deepActiveElement();
		if (e.shiftKey && (active === first || active === this.#surface)) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && active === last) {
			e.preventDefault();
			first.focus();
		}
	};

	// Covers the triggers and the overlay, whose events reach the host.
	#onPointerTrack = (e: PointerEvent) => {
		this.#pointerAt = [e.clientX, e.clientY];
	};

	#onTriggerPointerEnter = (e: PointerEvent) => {
		if (e.pointerType === "touch" || !this.#isHover()) return;
		const hold = this.#hoverHold;
		if (hold && hold[0] === e.clientX && hold[1] === e.clientY) return;
		this.#hoverHold = null;
		this.#scheduleHoverOpen(e.currentTarget as HTMLElement);
	};

	#onTriggerPointerLeave = (e: PointerEvent) => {
		this.#hoverHold = null;
		if (e.pointerType === "touch" || !this.#isHover()) return;
		this.#scheduleHoverClose();
	};

	#onSurfacePointerEnter = (e: PointerEvent) => {
		if (e.pointerType === "touch" || this.#hoverCloseTimer === null) return;
		clearTimeout(this.#hoverCloseTimer);
		this.#hoverCloseTimer = null;
	};

	#onSurfacePointerLeave = (e: PointerEvent) => {
		if (e.pointerType === "touch") return;
		this.#scheduleHoverClose();
	};

	#scheduleHoverOpen(trigger: HTMLElement): void {
		if (this.#hoverCloseTimer !== null) {
			clearTimeout(this.#hoverCloseTimer);
			this.#hoverCloseTimer = null;
		}
		if (this.#openIntent || this.#hoverOpenTimer !== null) return;
		const delay = this.#hoverDelay("hover-open-delay", 100);
		this.#hoverOpenTimer = window.setTimeout(() => {
			this.#hoverOpenTimer = null;
			if (this.#isHover() && !this.#openIntent) {
				this.#applyOpen({ trigger, peek: true });
			}
		}, delay);
	}

	// Only a peek closes on hover; a clicked one stays until dismissed.
	#scheduleHoverClose(): void {
		if (this.#hoverOpenTimer !== null) {
			clearTimeout(this.#hoverOpenTimer);
			this.#hoverOpenTimer = null;
		}
		if (!this.#openIntent || !this.#peek) return;
		if (this.#hoverCloseTimer !== null) return;
		const delay = this.#hoverDelay("hover-close-delay", 200);
		this.#hoverCloseTimer = window.setTimeout(() => {
			this.#hoverCloseTimer = null;
			if (this.#openIntent && this.#peek) this.hide();
		}, delay);
	}

	#clearHoverTimers(): void {
		if (this.#hoverOpenTimer !== null) {
			clearTimeout(this.#hoverOpenTimer);
			this.#hoverOpenTimer = null;
		}
		if (this.#hoverCloseTimer !== null) {
			clearTimeout(this.#hoverCloseTimer);
			this.#hoverCloseTimer = null;
		}
	}

	#hoverDelay(attr: string, fallback: number): number {
		const raw = this.getAttribute(attr);
		if (raw === null || raw === "") return fallback;
		const n = Number(raw);
		return Number.isFinite(n) && n >= 0 ? n : fallback;
	}
}

if (!customElements.get("neo-lightbox")) {
	customElements.define("neo-lightbox", NeoLightbox);
}
