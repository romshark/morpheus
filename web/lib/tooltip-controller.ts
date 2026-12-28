// Tooltip behavior shared by the <neo-tooltip> element and components that
// render a value bubble without registering that element (e.g. <neo-slider>,
// <neo-slider-range>). Operates on a host element. It resolves trigger +
// content from the host's children, runs hover/focus show-hide with the same
// pointer-events: none, role="tooltip", aria-describedby semantics,
// and positions the content on the same primitives as <neo-popover>.
//
// The host carries the config attributes (text, placement, hover-open-delay,
// hover-close-delay) and the reflected `open` state. A caller reads `open` and
// sets `text` on the host exactly as on the element. connect()/disconnect() are
// idempotent and reconnect-safe. A shadow-internal host is re-bound by its
// owner's connectedCallback (no nested element lifecycle fires for it).

import { setAriaRef } from "./aria-ref";
import { openCommand } from "./command";
import { observeManagedAttrs, setAttrIfChanged } from "./neo-morph-resilient";
import { type Placement, positionPanelResult, resolveCssLengthsPx, visibleViewportRect } from "./neo-position";
import { setTextInPlace } from "./shadow-utils";

const DEFAULT_OPEN_DELAY_MS = 350;
const DEFAULT_CLOSE_DELAY_MS = 0;
const GENERATED_ID_PREFIX = "neo-tooltip-";

let nextId = 0;

export class TooltipController {
	#host: HTMLElement;
	// Positioned in place of the content when the content is authored
	// light DOM, whose style belongs to the server.
	#panel: HTMLElement | null;
	#trigger: HTMLElement | null = null;
	#content: HTMLElement | null = null;
	#openTimer: number | null = null;
	#closeTimer: number | null = null;
	#resizeObserver: ResizeObserver | null = null;
	#childObserver: MutationObserver | null = null;
	#ariaObservers: MutationObserver[] = [];
	// The trigger's aria-describedby ids that aren't the tooltip's, kept ahead
	// of the tooltip in the chained description.
	#otherDescIds: string[] = [];
	#repositionFrame: number | null = null;
	// Resolved --neo-tooltip-screen-offset and --neo-tooltip-max-width in px,
	// cached per open. A moving trigger (slider thumb) repositions every frame;
	// re-probing each time inserts/measures/removes a throwaway node and forces a reflow.
	#edgeOffset: number | null = null;
	#maxWidth = 0;
	// Follow-drag baseline. During a drag the caller shifts the bubble by the
	// trigger's delta from where the last real placement put it, and no layout
	// is read per frame (see beginFollow / nudge / endFollow).
	#following = false;
	#baseLeft = 0;
	#baseTop = 0;
	// Set between hold() and release(), while the owner tracks a press.
	#held = false;
	#connected = false;
	#ready = false;
	// Rendered open state; `open` is its guarded reflection (see command).
	// The attribute mirrors this for the `[open]` CSS; intent is the truth.
	#openIntent = false;
	// Guards reflective `open` writes so they aren't read back as commands.
	#reflecting = false;

	constructor(host: HTMLElement, panel: HTMLElement | null = null) {
		this.#host = host;
		this.#panel = panel;
	}

	connect(): void {
		if (this.#connected) return;
		this.#connected = true;
		this.#bind();
		// Re-bind when a morph swaps the trigger/content subtree while the
		// host stays connected (no disconnect/connect fires).
		// Children are re-resolved from the DOM each time, never from a cached pointer.
		this.#childObserver = new MutationObserver(this.#onChildrenChanged);
		this.#childObserver.observe(this.#host, { childList: true, subtree: true });
		window.addEventListener("resize", this.#repositionOnAmbientChange);
		window.addEventListener("scroll", this.#repositionOnAmbientChange, true);
		// visualViewport.resize/scroll cover pinch-zoom and the iOS
		// virtual-keyboard inset; neither fires window.resize.
		window.visualViewport?.addEventListener("resize", this.#repositionOnAmbientChange);
		window.visualViewport?.addEventListener("scroll", this.#repositionOnAmbientChange);
	}

	disconnect(): void {
		if (!this.#connected) return;
		this.#connected = false;
		this.#clearTimers();
		this.#cancelReposition();
		this.#following = false;
		this.#held = false;
		this.#edgeOffset = null;
		this.#unbind();
		window.removeEventListener("resize", this.#repositionOnAmbientChange);
		window.removeEventListener("scroll", this.#repositionOnAmbientChange, true);
		window.visualViewport?.removeEventListener("resize", this.#repositionOnAmbientChange);
		window.visualViewport?.removeEventListener("scroll", this.#repositionOnAmbientChange);
		this.#childObserver?.disconnect();
		this.#childObserver = null;
	}

	// Resolve trigger + content from the live DOM and wire them.
	// Idempotent, a no-op once the same nodes are bound. A re-entrant observer call
	// after the auto-created content span settles is the loop fixpoint.
	#bind() {
		const wasReady = this.#ready;
		let content = this.#host.querySelector<HTMLElement>("[data-neo-tooltip-content]");
		const text = this.#host.getAttribute("text");
		// The id tells the generated span from authored content, which `text` never changes.
		if (content?.id.startsWith(GENERATED_ID_PREFIX)) {
			if (text === null) {
				// Without a bubble no pointerleave or blur is heard, and the open state
				// would carry over to the next text.
				this.hide();
				content.remove();
				content = null;
			} else if (content.textContent !== text) {
				content.textContent = text;
			}
		}
		if (!content && text !== null) {
			content = document.createElement("span");
			// biome-ignore lint/plugin/no-id-write: generated content span
			content.id = `${GENERATED_ID_PREFIX}${++nextId}`;
			content.setAttribute("data-neo-tooltip-content", "");
			content.textContent = text;
			this.#host.appendChild(content);
		}
		const trigger = this.#findTrigger(content);
		if (!trigger || !content) {
			this.#unbind();
			return;
		}
		if (trigger === this.#trigger && content === this.#content) return;
		this.#unbind();

		this.#trigger = trigger;
		this.#content = content;
		this.#otherDescIds = [];
		this.#syncAria();
		this.#ariaObservers = [
			observeManagedAttrs(trigger, ["aria-describedby"], this.#syncAria),
			observeManagedAttrs(content, ["role"], this.#syncAria),
		];

		trigger.addEventListener("pointerenter", this.#onPointerEnter);
		trigger.addEventListener("pointerleave", this.#onPointerLeave);
		trigger.addEventListener("focus", this.#onFocus);
		trigger.addEventListener("blur", this.#onBlur);
		trigger.addEventListener("keydown", this.#onKeyDown);

		this.#resizeObserver = new ResizeObserver(() => {
			// A follow drag positions the bubble itself; skip so a text-width
			// change mid-drag doesn't force a reflow (settled on endFollow).
			if (this.#openIntent && !this.#following) this.#position();
		});
		this.#resizeObserver.observe(content);
		this.#ready = true;
		// attributeChanged swallows the `open` command while #ready is false.
		// Re-read it once binding completes (initial connect, or a trigger that
		// streams in after connect) to adopt or normalize an authored `open`.
		if (!wasReady) this.#syncOpen();
	}

	// Chains the tooltip onto the trigger's aria-describedby, after the ids the
	// trigger already carries. An empty attribute is this method's own
	// reflection write, not a list from the server.
	#syncAria = (): void => {
		const trigger = this.#trigger;
		const content = this.#content;
		if (!trigger || !content) return;
		setAttrIfChanged(content, "role", "tooltip");
		const raw = trigger.getAttribute("aria-describedby");
		if (raw !== "") {
			this.#otherDescIds = (raw ?? "").split(/\s+/).filter((id) => id !== "" && id !== content.id);
		}
		// The IDREF list keeps an id whose element doesn't exist yet, as when it
		// comes later in the page. Reflection takes elements and can't.
		if (content.id !== "" && content.getRootNode() === trigger.getRootNode()) {
			setAttrIfChanged(trigger, "aria-describedby", [...this.#otherDescIds, content.id].join(" "));
			return;
		}
		const root = trigger.getRootNode() as Document | ShadowRoot;
		const others = this.#otherDescIds
			.map((id) => root.getElementById(id))
			.filter((el): el is HTMLElement => el !== null);
		setAriaRef(trigger, "aria-describedby", [...others, content]);
	};

	#unbind() {
		for (const o of this.#ariaObservers) o.disconnect();
		this.#ariaObservers = [];
		if (this.#trigger) {
			this.#trigger.removeEventListener("pointerenter", this.#onPointerEnter);
			this.#trigger.removeEventListener("pointerleave", this.#onPointerLeave);
			this.#trigger.removeEventListener("focus", this.#onFocus);
			this.#trigger.removeEventListener("blur", this.#onBlur);
			this.#trigger.removeEventListener("keydown", this.#onKeyDown);
			if (this.#otherDescIds.length > 0) {
				setAttrIfChanged(this.#trigger, "aria-describedby", this.#otherDescIds.join(" "));
			} else {
				this.#trigger.removeAttribute("aria-describedby");
			}
		}
		this.#resizeObserver?.disconnect();
		this.#resizeObserver = null;
		this.#trigger = null;
		this.#content = null;
		this.#ready = false;
	}

	#onChildrenChanged = () => {
		this.#bind();
	};

	// Forwarded from the element's attributeChangedCallback; direct callers
	// use setText() for the same content-text update without an attr round-trip.
	attributeChanged(name: string): void {
		if (name === "open") {
			// Skip our own guarded reflection so it isn't read back as a command.
			if (!this.#ready || this.#reflecting) return;
			this.#syncOpen();
		} else if (name === "text") {
			// Also called before connect(), which binds on its own.
			if (this.#connected) this.#bind();
		} else if (name === "placement") {
			if (this.#ready && this.#openIntent) this.#position();
		}
	}

	// Reconcile the `open` command from author markup, a morph, or a framework
	// binding with the intent (see command). Absent keeps state, re-asserting
	// the attribute after a morph strip; a present/`false` command opens/closes.
	#syncOpen(): void {
		const cmd = openCommand(this.#host);
		if (cmd === null) {
			// Re-assert `[open]` after a morph strip and reposition,
			// since the trigger may have moved with it.
			if (this.#openIntent) {
				this.#reflectOpen();
				this.#position();
			}
			return;
		}
		if (cmd === "open") {
			if (this.#openIntent) this.#position();
			else this.show();
		} else if (this.#openIntent) {
			this.hide();
		} else {
			this.#reflectClose();
		}
	}

	// Set the bubble text. Mirrors to the host `text` attribute so the host
	// stays the single source of truth a later #bind() reads from.
	setText(value: string): void {
		// Skip redundant writes; update the bubble text in place so a slider
		// drag doesn't orphan a text node every frame.
		if (this.#host.getAttribute("text") === value && this.#content?.textContent === value) return;
		this.#host.setAttribute("text", value);
		if (this.#content) setTextInPlace(this.#content, value);
	}

	show(): void {
		this.#clearCloseTimer();
		if (this.#openIntent) return;
		this.#openIntent = true;
		this.#reflectOpen();
		if (this.#ready) this.#position();
	}

	hide(): void {
		this.#clearOpenTimer();
		this.#cancelReposition();
		this.#following = false;
		// Re-probe --neo-tooltip-screen-offset on the next open in case a
		// theme or viewport change moved it while closed.
		this.#edgeOffset = null;
		if (!this.#openIntent) return;
		this.#openIntent = false;
		this.#reflectClose();
	}

	// Open for a press the owner tracks with pointer capture (slider thumb).
	// Capture fires pointerleave on the trigger, which would close the bubble
	// mid-press, so pointerleave is ignored until release().
	hold(): void {
		this.#held = true;
		this.show();
	}

	// End a hold() and close. A release off the trigger fires no pointerleave on it,
	// which would leave the bubble open until blur. On the trigger the
	// browser fires pointerenter after pointerup, which reopens it.
	release(): void {
		if (!this.#held) return;
		this.#held = false;
		this.hide();
	}

	#cancelReposition(): void {
		if (this.#repositionFrame === null) return;
		cancelAnimationFrame(this.#repositionFrame);
		this.#repositionFrame = null;
	}

	// State -> attribute, guarded so the reflected write isn't read back as
	// a command. `open` (value-less) matches the `[open]` CSS the same as the
	// author's `open`/`open="true"`; leave an existing attribute in place.
	#reflectOpen(): void {
		if (this.#host.hasAttribute("open")) return;
		this.#reflecting = true;
		try {
			this.#host.setAttribute("open", "");
		} finally {
			this.#reflecting = false;
		}
	}

	#reflectClose(): void {
		if (!this.#host.hasAttribute("open")) return;
		this.#reflecting = true;
		try {
			this.#host.removeAttribute("open");
		} finally {
			this.#reflecting = false;
		}
	}

	// Public hook for triggers that move while open (e.g. <neo-slider> thumb).
	// A CSS `left` change fires none of our existing listeners.
	// Coalesced into 1 reflow per frame. A drag emits many pointermoves
	// (and a 2-way value binding echoes each back), and a synchronous
	// #position() per call would relayout the document several times a frame.
	reposition(): void {
		if (!this.#openIntent || this.#repositionFrame !== null) return;
		this.#repositionFrame = requestAnimationFrame(() => {
			this.#repositionFrame = null;
			if (this.#openIntent) this.#position();
		});
	}

	// Follow-drag protocol for a trigger that moves along a single axis (slider thumb).
	// beginFollow places the bubble once and snapshots that inline position;
	// nudge(dx, dy) then shifts it by the trigger's pixel delta with a plain style
	// write and no layout read, which spares a drag over a heavy page a forced reflow
	// per frame; endFollow settles the exact placement.
	beginFollow(): void {
		if (!this.#openIntent) return;
		this.#cancelReposition();
		this.#following = false;
		this.#position();
		this.#following = true;
		const bubble = this.#bubble();
		this.#baseLeft = parseFloat(bubble?.style.left || "0") || 0;
		this.#baseTop = parseFloat(bubble?.style.top || "0") || 0;
	}

	nudge(dx: number, dy: number): void {
		const bubble = this.#bubble();
		if (!this.#following || !bubble) return;
		bubble.style.left = `${this.#baseLeft + dx}px`;
		bubble.style.top = `${this.#baseTop + dy}px`;
	}

	#bubble(): HTMLElement | null {
		return this.#content && (this.#panel ?? this.#content);
	}

	endFollow(): void {
		if (!this.#following) return;
		this.#following = false;
		this.reposition();
	}

	#findTrigger(content: HTMLElement | null): HTMLElement | null {
		for (const child of Array.from(this.#host.children)) {
			if (child === content) continue;
			return child as HTMLElement;
		}
		return null;
	}

	// Touch is excluded so a long-press doesn't open the tooltip, because
	// finger input has no real "hover" intent and the OS-level long-press
	// (callout / context menu) competes for the gesture anyway.
	// Mouse and pen still go through normally.
	#onPointerEnter = (e: PointerEvent) => {
		if (e.pointerType === "touch") return;
		this.#clearCloseTimer();
		if (this.#openIntent) return;
		const delay = this.#readDelayAttr("hover-open-delay", DEFAULT_OPEN_DELAY_MS);
		if (delay <= 0) {
			this.show();
			return;
		}
		this.#openTimer = window.setTimeout(() => {
			this.#openTimer = null;
			this.show();
		}, delay);
	};

	#onPointerLeave = (e: PointerEvent) => {
		if (e.pointerType === "touch" || this.#held) return;
		this.#clearOpenTimer();
		if (!this.#openIntent) return;
		const delay = this.#readDelayAttr("hover-close-delay", DEFAULT_CLOSE_DELAY_MS);
		if (delay <= 0) {
			this.hide();
			return;
		}
		this.#closeTimer = window.setTimeout(() => {
			this.#closeTimer = null;
			this.hide();
		}, delay);
	};

	// Focus reveals immediately because focus is intentional and a hover
	// delay would feel unresponsive. Gated on :focus-visible so a tap-induced
	// focus (which fires after click on iOS Safari and similar) doesn't pop
	// the tooltip back open after the user activated the trigger;
	// keyboard focus still satisfies :focus-visible and opens normally.
	#onFocus = () => {
		this.#clearOpenTimer();
		this.#clearCloseTimer();
		if (!this.#trigger) return;
		try {
			if (!this.#trigger.matches(":focus-visible")) return;
		} catch {
			// Older browsers without :focus-visible fall through and show.
		}
		this.show();
	};

	#onBlur = () => {
		this.#clearOpenTimer();
		this.hide();
	};

	// APG: Escape dismisses a tooltip without moving focus.
	#onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape" && this.#openIntent) {
			// Uncanceled, Escape also leaves macOS full screen in Safari.
			e.preventDefault();
			e.stopPropagation();
			this.hide();
		}
	};

	#repositionOnAmbientChange = () => {
		if (this.#openIntent) this.#position();
	};

	#position() {
		const bubble = this.#bubble();
		if (!this.#trigger || !bubble) return;
		const placement = (this.#host.getAttribute("placement") as Placement | null) ?? "bottom-start";
		if (this.#edgeOffset === null) {
			const [edgeOffset, maxWidth] = resolveCssLengthsPx(this.#host, [
				{ varName: "--neo-tooltip-screen-offset", fallback: "8px" },
				{ varName: "--neo-tooltip-max-width", fallback: "18rem" },
			]) as number[];
			this.#edgeOffset = edgeOffset;
			this.#maxWidth = maxWidth;
		}
		const edgeOffset = this.#edgeOffset;
		const triggerGap = 6;

		bubble.style.maxWidth = "";
		bubble.style.maxHeight = "";
		if (!intersectsVisualViewport(this.#trigger)) {
			bubble.style.visibility = "hidden";
			return;
		}
		// Flip to the opposite side when the bubble doesn't fit, and hide it when
		// neither side fits. Clamped into the window, it would cover the trigger.
		// The inline max-width placement writes overrides the CSS cap, which
		// therefore goes in as `maxWidth`.
		const fit = positionPanelResult(this.#trigger, bubble, placement, edgeOffset, triggerGap, {
			minFitHeight: "content",
			minFitWidth: "content",
			maxWidth: this.#maxWidth > 0 ? this.#maxWidth : undefined,
		});
		bubble.style.visibility = fit.fitsFitSize ? "" : "hidden";
	}

	#readDelayAttr(name: string, fallback: number): number {
		const raw = this.#host.getAttribute(name);
		if (raw === null) return fallback;
		const n = parseInt(raw, 10);
		return Number.isFinite(n) && n >= 0 ? n : fallback;
	}

	#clearOpenTimer() {
		if (this.#openTimer !== null) {
			window.clearTimeout(this.#openTimer);
			this.#openTimer = null;
		}
	}

	#clearCloseTimer() {
		if (this.#closeTimer !== null) {
			window.clearTimeout(this.#closeTimer);
			this.#closeTimer = null;
		}
	}

	#clearTimers() {
		this.#clearOpenTimer();
		this.#clearCloseTimer();
	}
}

function intersectsVisualViewport(el: HTMLElement): boolean {
	const rect = el.getBoundingClientRect();
	if (rect.width <= 0 || rect.height <= 0) return false;

	const view = visibleViewportRect();
	return rect.right > view.left && rect.left < view.right && rect.bottom > view.top && rect.top < view.bottom;
}
