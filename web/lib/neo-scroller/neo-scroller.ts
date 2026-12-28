// The scroll container and the arrows render in the shadow root, out of a
// morph's reach. The items stay in light DOM, assigned to the default slot.

import "../neo-icon";
import { warnBadAxis } from "../command";
import { isRTL } from "../direction";
import { setState } from "../internal-state";

const CURRENT = '[aria-current]:not([aria-current="false"]), [aria-selected="true"]';

const TEMPLATE = document.createElement("template");
// Shadow CSS notes, kept out of the template string so the minifier drops them.
// - [data-neo-scroller-track]: width max-content makes the scrollable overflow
//   include its inline-end padding, which a padded scroll container drops in
//   some engines. The padding keeps item focus rings inside the clip.
// - mask-image: fades only the edges that have more items. --_fs and --_fe
//   are the fade widths at the start and the end, 0 at an end.
// - --_pad: the default scroll padding snaps an item past the arrow at its
//   edge, not under it.
// - --_snap: none voids "inline none", and a declaration invalid at
//   computed-value time falls back to the initial value, which is none.
// - Vertical: grid-template-rows minmax(0, 1fr) caps the viewport at the
//   host's height or max-height, which lets it scroll.
// - Arrows overlay the viewport in 1 grid cell. They read the --neo-button-*
//   tokens, which carry a theme's button look into the shadow root.
//   A page restyles them through ::part(prev) and ::part(next).
// - :state(ready) arms the arrow transition. Without it the arrows fade from
//   their unset first style to the edge state on upgrade.
// - Print: Firefox prints a copy of the page without custom states, which shows
//   both arrows and fades. WebKit prints nothing of an element with a gradient mask.
TEMPLATE.innerHTML = `
<style>
  :host {
    --_size: var(--neo-scroller-button-size, 2rem);
    --_inset: var(--neo-scroller-button-inset, calc(var(--page-spacing, 0.25rem) * 1));
    --_fade: var(--neo-scroller-fade, 2.5rem);
    --_pad: var(--neo-scroller-scroll-padding, calc(var(--_size) + var(--_inset)));
    --_snap: var(--neo-scroller-snap, mandatory);
    --_duration: calc(var(--neo-scroller-duration, 150ms) * var(--neo-duration-scale, 1));
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    min-width: 0;
  }
  [data-neo-scroller-viewport] {
    --_fs: 0px;
    --_fe: 0px;
    grid-area: 1 / 1;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-inline: contain;
    scrollbar-width: none;
    scroll-snap-type: inline var(--_snap);
    scroll-padding-inline: var(--_pad);
    mask-image: linear-gradient(to right, transparent, #000 var(--_fs), #000 calc(100% - var(--_fe)), transparent);
  }
  [data-neo-scroller-viewport]::-webkit-scrollbar {
    display: none;
  }
  :host(:dir(rtl)) [data-neo-scroller-viewport] {
    mask-image: linear-gradient(to left, transparent, #000 var(--_fs), #000 calc(100% - var(--_fe)), transparent);
  }
  :host([orientation="vertical"]) {
    grid-template-rows: minmax(0, 1fr);
    align-items: stretch;
  }
  :host([orientation="vertical"]) [data-neo-scroller-viewport] {
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior-inline: auto;
    scroll-snap-type: block var(--_snap);
    scroll-padding-inline: 0;
    scroll-padding-block: var(--_pad);
    mask-image: linear-gradient(to bottom, transparent, #000 var(--_fs), #000 calc(100% - var(--_fe)), transparent);
  }
  :host(:not(:state(start))) [data-neo-scroller-viewport] {
    --_fs: var(--_fade);
  }
  :host(:not(:state(end))) [data-neo-scroller-viewport] {
    --_fe: var(--_fade);
  }
  [data-neo-scroller-track] {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--neo-scroller-gap, calc(var(--page-spacing, 0.25rem) * 1));
    width: max-content;
    min-width: 100%;
    padding: var(--neo-scroller-padding, calc(var(--page-spacing, 0.25rem) * 1));
  }
  :host([orientation="vertical"]) [data-neo-scroller-track] {
    flex-direction: column;
    align-items: stretch;
    width: auto;
    min-width: 0;
    height: max-content;
    min-height: 100%;
  }
  ::slotted(*) {
    flex: none;
    scroll-snap-align: start;
  }
  [data-neo-scroller-prev],
  [data-neo-scroller-next] {
    grid-area: 1 / 1;
    z-index: 1;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: var(--_size);
    height: var(--_size);
    margin-inline: var(--_inset);
    border: var(--neo-button-border-width, 1px) solid var(--neo-button-border-color, var(--btn-border, transparent));
    border-radius: var(--neo-button-radius, var(--page-radius, 0.25rem));
    background: var(--neo-button-bg, var(--btn-bg, Canvas));
    color: var(--neo-button-color, var(--btn-fg, CanvasText));
    box-shadow: var(--neo-button-shadow, 0 1px 2px rgba(0, 0, 0, 0.1));
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  :host(:state(ready)) [data-neo-scroller-prev],
  :host(:state(ready)) [data-neo-scroller-next] {
    transition:
      opacity var(--_duration) var(--neo-easing, ease),
      visibility var(--_duration) allow-discrete,
      background-color var(--_duration) var(--neo-easing, ease);
  }
  [data-neo-scroller-prev] {
    justify-self: start;
  }
  [data-neo-scroller-next] {
    justify-self: end;
  }
  :host([orientation="vertical"]) [data-neo-scroller-prev],
  :host([orientation="vertical"]) [data-neo-scroller-next] {
    justify-self: center;
    margin: var(--_inset) 0;
  }
  :host([orientation="vertical"]) [data-neo-scroller-prev] {
    align-self: start;
  }
  :host([orientation="vertical"]) [data-neo-scroller-next] {
    align-self: end;
  }
  [data-neo-scroller-prev]:hover,
  [data-neo-scroller-next]:hover {
    background: var(--neo-button-hover-bg, var(--btn-hover-bg, color-mix(in srgb, CanvasText 8%, Canvas)));
  }
  :host(:state(start)) [data-neo-scroller-prev],
  :host(:state(end)) [data-neo-scroller-next] {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }
  [data-neo-scroller-icon] {
    display: block;
    width: 1rem;
    height: 1rem;
  }
  :host(:dir(rtl)) [data-neo-scroller-icon] {
    scale: -1 1;
  }
  :host([orientation="vertical"]) [data-neo-scroller-icon] {
    rotate: 90deg;
  }
  @media (forced-colors: active) {
    [data-neo-scroller-prev],
    [data-neo-scroller-next] {
      border: 1px solid ButtonText;
      background: ButtonFace;
      color: ButtonText;
    }
  }
  @media print {
    [data-neo-scroller-viewport] {
      mask-image: none !important;
    }
    [data-neo-scroller-prev],
    [data-neo-scroller-next] {
      display: none;
    }
  }
</style>
<div data-neo-scroller-viewport part="viewport"><div data-neo-scroller-track><slot></slot></div></div>
<div data-neo-scroller-prev part="prev" aria-hidden="true"><slot name="prev"><neo-icon name="chevron-left" data-neo-scroller-icon></neo-icon></slot></div>
<div data-neo-scroller-next part="next" aria-hidden="true"><slot name="next"><neo-icon name="chevron-right" data-neo-scroller-icon></neo-icon></slot></div>
`;

const SORTABLE_EVENTS = ["neo-sortable-start", "neo-sortable-move", "neo-sortable-end"];

// Honors the OS setting and the kit's :root[data-pref-reduced-motion].
function reducedMotion(): boolean {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-pref-reduced-motion")
	);
}

export class NeoScroller extends HTMLElement {
	static readonly observedAttributes = ["orientation"];

	#internals: ElementInternals;
	#viewport: HTMLElement;
	#track: HTMLElement;
	#slot: HTMLSlotElement;
	#mutationObserver = new MutationObserver(() => this.#sync());
	#resizeObserver = new ResizeObserver(() => this.#onResize());
	// The current item at the last sync. A new one scrolls into view, which
	// leaves a user scroll alone across a morph that keeps the same item.
	#current: Element | null = null;
	// False until the current item has been scrolled to in a measurable
	// viewport. That first scroll jumps, later ones animate.
	#positioned = false;
	// The last scroll stopped short at the end of the items parsed so far. It
	// repeats as the rest arrive, until the user takes over.
	#provisional = false;
	#edgeFrame = 0;
	#readyFrame = 0;
	#sorting = false;

	constructor() {
		super();
		this.#internals = this.attachInternals();
		const root = this.attachShadow({ mode: "open" });
		root.appendChild(TEMPLATE.content.cloneNode(true));
		this.#viewport = root.querySelector("[data-neo-scroller-viewport]") as HTMLElement;
		this.#track = root.querySelector("[data-neo-scroller-track]") as HTMLElement;
		this.#slot = root.querySelector("slot:not([name])") as HTMLSlotElement;
		// The host and its shadow outlive a morph and a reconnect,
		// which lets these listeners bind once.
		root.querySelector("[data-neo-scroller-prev]")?.addEventListener("click", () => this.#step(-1));
		root.querySelector("[data-neo-scroller-next]")?.addEventListener("click", () => this.#step(1));
		this.#viewport.addEventListener("scroll", () => this.#scheduleEdges(), { passive: true });
		for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
			this.addEventListener(type, () => (this.#provisional = false), { capture: true, passive: true });
		}
	}

	connectedCallback() {
		this.#mutationObserver.observe(this, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["aria-current", "aria-selected"],
		});
		// The viewport for its own size, the track for the content size.
		this.#resizeObserver.observe(this.#viewport);
		this.#resizeObserver.observe(this.#track);
		// On the document, because an item dragged to another list sends its
		// events from there. <neo-sortable> sets :state(active) before each.
		for (const type of SORTABLE_EVENTS) document.addEventListener(type, this.#syncSorting, true);
		warnBadAxis(this);
		this.#sync();
		// The 1st frame styles the arrows at their edge state, the 2nd arms
		// the transition. The layout reads in #sync style the arrows before
		// the edge states are set.
		this.#readyFrame = requestAnimationFrame(() => {
			this.#readyFrame = requestAnimationFrame(() => {
				this.#readyFrame = 0;
				setState(this.#internals, "ready", true);
			});
		});
	}

	// An axis change zeroes both offsets, because overflow: hidden keeps the
	// old axis offset and would leave the content shifted. The current item
	// then jumps back into view.
	attributeChangedCallback(_name: string, oldValue: string | null, newValue: string | null) {
		if (oldValue === newValue || !this.isConnected) return;
		warnBadAxis(this);
		this.#viewport.scrollTo({ left: 0, top: 0, behavior: "instant" });
		this.#positioned = false;
		if (this.#current) this.#reveal(this.#current);
		this.#updateEdges();
	}

	disconnectedCallback() {
		this.#mutationObserver.disconnect();
		this.#resizeObserver.disconnect();
		for (const type of SORTABLE_EVENTS) document.removeEventListener(type, this.#syncSorting, true);
		cancelAnimationFrame(this.#edgeFrame);
		this.#edgeFrame = 0;
		cancelAnimationFrame(this.#readyFrame);
		this.#readyFrame = 0;
		setState(this.#internals, "ready", false);
	}

	#sync() {
		const current = this.querySelector(CURRENT);
		if (current !== this.#current) {
			this.#current = current;
			if (current) this.#reveal(current);
		}
		// A sortable removed mid-drag sends no end event to this host.
		if (this.#sorting) this.#syncSorting();
		this.#updateEdges();
	}

	// Not neo-scroller:has(neo-sortable:state(active)) in CSS. In Chrome,
	// a :state() inside :has() makes every custom state change on the page
	// recalc the style of the whole document.
	#syncSorting = () => {
		this.#sorting = this.querySelector("neo-sortable:state(active)") !== null;
		setState(this.#internals, "sorting", this.#sorting);
	};

	#onResize() {
		if ((!this.#positioned || this.#provisional) && this.#current) this.#reveal(this.#current);
		this.#updateEdges();
	}

	get #vertical(): boolean {
		return this.getAttribute("orientation") === "vertical";
	}

	get #rtl(): boolean {
		return !this.#vertical && isRTL(this);
	}

	// Viewport length along the scroll axis.
	get #size(): number {
		return this.#vertical ? this.#viewport.clientHeight : this.#viewport.clientWidth;
	}

	// Scroll offset from the start, positive in both directions.
	// Right to left, scrollLeft runs from 0 to negative values.
	get #pos(): number {
		if (this.#vertical) return this.#viewport.scrollTop;
		const left = this.#viewport.scrollLeft;
		return this.#rtl ? -left : left;
	}

	get #max(): number {
		const v = this.#viewport;
		return Math.max(0, this.#vertical ? v.scrollHeight - v.clientHeight : v.scrollWidth - v.clientWidth);
	}

	#scrollTo(pos: number, behavior: ScrollBehavior) {
		const p = Math.min(Math.max(pos, 0), this.#max);
		if (this.#vertical) this.#viewport.scrollTo({ top: p, behavior });
		else this.#viewport.scrollTo({ left: this.#rtl ? -p : p, behavior });
	}

	// Start and end of el along the scroll axis, in scroll content coordinates.
	#span(el: Element): { start: number; end: number } {
		const r = el.getBoundingClientRect();
		const v = this.#viewport.getBoundingClientRect();
		const offset = this.#vertical ? r.top - v.top : this.#rtl ? v.right - r.right : r.left - v.left;
		const start = offset + this.#pos;
		return { start, end: start + (this.#vertical ? r.height : r.width) };
	}

	// Scroll padding at the start and the end, which offsets every snap
	// position. getComputedStyle leaves a percentage unresolved.
	#padding(): [number, number] {
		const s = getComputedStyle(this.#viewport);
		const size = this.#size;
		const px = (v: string) => (v.endsWith("%") ? (Number.parseFloat(v) / 100) * size : Number.parseFloat(v) || 0);
		return this.#vertical
			? [px(s.scrollPaddingBlockStart), px(s.scrollPaddingBlockEnd)]
			: [px(s.scrollPaddingInlineStart), px(s.scrollPaddingInlineEnd)];
	}

	// Centers el, and a mandatory snap moves that to the nearest item edge.
	// Not Element.scrollIntoView, which also scrolls every scrollable
	// ancestor, the page included.
	#reveal(el: Element) {
		const size = this.#size;
		if (size === 0) return;
		const { start, end } = this.#span(el);
		const target = (start + end) / 2 - size / 2;
		const smooth = this.#positioned && !this.#provisional && !reducedMotion();
		this.#positioned = true;
		this.#provisional = document.readyState === "loading" && target > this.#max;
		this.#scrollTo(target, smooth ? "smooth" : "instant");
	}

	// Brings the first item cut off at the end to the start, past the scroll
	// padding there, which is that item's snap position. For -1 it scrolls
	// back until the last item cut off at the start fits, to the first snap
	// position at or past that point: a nearest-snap pick could land short and
	// cut the item at the end. An item longer than the view, or none, falls
	// back to a step of the view length less both paddings.
	#step(dir: -1 | 1) {
		const pos = this.#pos;
		const size = this.#size;
		const [startPad, endPad] = this.#padding();
		const items = this.#items();
		let target: number | null = null;
		if (dir > 0) {
			const viewEnd = pos + size - endPad;
			for (const item of items) {
				const { start, end } = this.#span(item);
				if (end > viewEnd + 1) {
					if (start - startPad > pos + 1) target = start - startPad;
					break;
				}
			}
		} else {
			const viewStart = pos + startPad;
			let cut = items.length - 1;
			while (cut >= 0 && this.#span(items[cut]).start >= viewStart - 1) cut--;
			if (cut >= 0) {
				const fit = this.#span(items[cut]).end - size + endPad;
				for (let i = 0; i <= cut; i++) {
					const snap = this.#span(items[i]).start - startPad;
					if (snap >= fit - 1) {
						if (snap < pos - 1) target = snap;
						break;
					}
				}
			}
		}
		target ??= pos + dir * Math.max(size - startPad - endPad, size / 2);
		this.#scrollTo(target, reducedMotion() ? "instant" : "smooth");
	}

	// A [data-neo-scroller-items] child lends its children as the items, for
	// a list element such as <neo-sortable> that has to stay their parent.
	#items(): Element[] {
		return this.#slot
			.assignedElements()
			.flatMap((el) => (el.hasAttribute("data-neo-scroller-items") ? [...el.children] : [el]));
	}

	#scheduleEdges() {
		if (this.#edgeFrame) return;
		this.#edgeFrame = requestAnimationFrame(() => {
			this.#edgeFrame = 0;
			this.#updateEdges();
		});
	}

	// 1px of slack absorbs the fractional offsets of a zoomed page. Both
	// reads come first, because a layout read after a state change forces
	// a style recalc.
	#updateEdges() {
		const pos = this.#pos;
		const max = this.#max;
		setState(this.#internals, "start", pos <= 1);
		setState(this.#internals, "end", pos >= max - 1);
	}
}

if (!customElements.get("neo-scroller")) {
	customElements.define("neo-scroller", NeoScroller);
}
