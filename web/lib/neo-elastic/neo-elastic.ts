// Animated `height: auto` substitute. The children stay where the server renders them,
// slotted into a shadow wrapper that is the ResizeObserver target.
// Height only, because animating width re-wraps text mid-animation and looks broken.

import { boolAttr } from "../command";
import { attachHostStyle, type HostStyle } from "../host-style";
import { assignChildren, attachSlotRoot } from "../slot-root";

// [data-neo-elastic-content] is a block formatting context (flow-root). Without it
// a child's margin-top collapses through the wrapper to the host, whose overflow:
// hidden traps it, and the measured height comes out short by that margin.
const SHADOW_HTML =
	"<style>[data-neo-elastic-content] { display: flow-root; }</style>" +
	'<div data-neo-elastic-content part="content"><slot></slot></div>';

export class NeoElastic extends HTMLElement {
	static readonly observedAttributes = ["open"];

	#slot: HTMLSlotElement;
	#inner: HTMLElement;
	// Holds the pinned height.
	#hostStyle: HostStyle;
	#placeholder: HTMLTemplateElement | null = null;
	#resizeObserver: ResizeObserver | null = null;
	#mutationObserver: MutationObserver | null = null;
	#firstMeasure = true;
	// The state at the last #applyHeight.
	#open = false;
	#pinnedHeight: number | null = null;
	#applyScheduled = false;
	#runs = 0;

	constructor() {
		super();
		this.#slot = attachSlotRoot(this, SHADOW_HTML);
		this.#hostStyle = attachHostStyle(this.shadowRoot!);
		this.#inner = this.shadowRoot!.querySelector<HTMLElement>("[data-neo-elastic-content]")!;
	}

	connectedCallback() {
		if (!this.#mutationObserver) {
			this.#resizeObserver = new ResizeObserver(() => this.#applyHeight());
			this.#resizeObserver.observe(this.#inner);
			this.#mutationObserver = new MutationObserver(() => this.#sync());
			this.#mutationObserver.observe(this, { childList: true });
		}
		this.#sync();
	}

	disconnectedCallback() {
		this.#resizeObserver?.disconnect();
		this.#mutationObserver?.disconnect();
		this.#resizeObserver = null;
		this.#mutationObserver = null;
		this.#firstMeasure = true;
		this.#pinnedHeight = null;
	}

	attributeChangedCallback() {
		// Defer to a microtask. A morph that toggles `open` usually swaps the
		// content in the same task, and measuring before it settles pins the
		// old content's height.
		if (this.#applyScheduled) return;
		this.#applyScheduled = true;
		queueMicrotask(() => {
			this.#applyScheduled = false;
			this.#applyHeight();
		});
	}

	#sync() {
		this.#placeholder = this.querySelector<HTMLTemplateElement>(":scope > template[data-neo-async-placeholder]");
		assignChildren(this, this.#slot);
		this.#applyHeight();
	}

	// Pins the host height. `animate: false` snaps it, for the first paint,
	// where a transition from implicit `auto` animates inconsistently across browsers.
	#pin(height: number, animate = true): void {
		const style = this.#hostStyle;
		this.#pinnedHeight = height;
		if (!animate) style.setProperty("transition", "none", "important");
		style.setProperty("height", `${height}px`, "important");
		if (animate) return;
		void this.offsetHeight;
		style.removeProperty("transition");
	}

	#applyHeight() {
		const open = boolAttr(this, "open", true);
		const closing = this.#open && !open;
		this.#open = open;
		// A 0px host only clips the content, which stays in the Tab order and the
		// accessibility tree. `inert` removes it from both, from the collapse start
		// to the next expand start. toggleAttribute writes only on a change.
		this.#inner.toggleAttribute("inert", !open);
		const height = open ? this.#inner.offsetHeight : 0;

		// With no box, as in a closed tab panel, the content measures 0px. The first
		// measure with a box snaps again, which shows the content at full height.
		if (open && this.#inner.getClientRects().length === 0) {
			this.#firstMeasure = true;
			return;
		}

		if (this.#firstMeasure) {
			this.#firstMeasure = false;
			this.#pin(height, false);
			if (closing) this.#resetToPlaceholder();
			return;
		}

		// Skip the redundant write to avoid a spurious start event with
		// from === to (ResizeObserver fires on zero-delta noise).
		const from = this.#pinnedHeight ?? this.offsetHeight;
		if (from === height) {
			// Already 0px, as with empty content. No transition ends in the reset.
			if (closing) this.#resetToPlaceholder();
			return;
		}

		this.#pin(height);
		this.dispatchEvent(
			new CustomEvent("neo-elastic-start", {
				bubbles: true,
				detail: { from, to: height },
			}),
		);
		void this.#finish();
	}

	// transitionend is no substitute. It never fires for a 0s transition, as with
	// reduced motion, nor for a host that is or becomes display: none.
	async #finish() {
		const run = ++this.#runs;
		const transition = this.getAnimations().find(
			(a) => a instanceof CSSTransition && a.transitionProperty === "height",
		);
		await transition?.finished.catch(() => {});
		// A newer height change cancels the transition and fires its own end event.
		if (run !== this.#runs || !this.isConnected) return;
		this.dispatchEvent(
			new CustomEvent("neo-elastic-end", {
				bubbles: true,
				detail: { height: this.#inner.offsetHeight },
			}),
		);
		if (!boolAttr(this, "open", true)) this.#resetToPlaceholder();
	}

	#resetToPlaceholder() {
		if (!boolAttr(this, "reset-on-collapse", false)) return;
		const placeholder = this.#placeholder;
		if (!placeholder) return;
		for (const child of Array.from(this.childNodes)) {
			if (child !== placeholder) child.remove();
		}
		this.append(placeholder.content.cloneNode(true));
	}
}

if (!customElements.get("neo-elastic")) {
	customElements.define("neo-elastic", NeoElastic);
}
