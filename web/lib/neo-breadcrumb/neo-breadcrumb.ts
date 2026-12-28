// Author writes the full trail in light DOM; the component redistributes
// those nodes at runtime, collapsing middle items into an overflow popover
// at narrow widths. A collapsed item is left out of the host's slot, which
// writes nothing a morph could strip. Menu items are clones with
// aria-current stripped so the active-page styling stays on the
// still-visible item.

import "../neo-button";
import "../neo-icon";
import "../neo-navgroup";
import "../neo-popover";
import { labelAttr } from "../label-name";
import { observeManagedAttrs } from "../neo-morph-resilient";
import type { NeoPopover } from "../neo-popover";
import { assignChildren, attachSlotRoot, slottables } from "../slot-root";

const ATTR_MORE_LABEL = "more-label";

const POPOVER_ATTRS = [
	"placement",
	"screen-offset",
	"follow-scroll",
	"clamp-placement",
	"min-fit-height",
	"min-fit-width",
	"min-open-height",
	"min-open-width",
] as const;

type PopoverAttr = (typeof POPOVER_ATTRS)[number];

const BOOLEAN_POPOVER_ATTRS = new Set<PopoverAttr>(["clamp-placement"]);

export class NeoBreadcrumb extends HTMLElement {
	static readonly observedAttributes = [...POPOVER_ATTRS, ATTR_MORE_LABEL];

	#slot: HTMLSlotElement;
	#hidden = new Set<Node>();
	#hostAttrObserver: MutationObserver | null = null;
	// All authored children in source order; the adapter hides/shows them.
	#trailNodes: HTMLElement[] = [];
	// Items only, used for menu cloning and the index math deciding
	// which separators sit between hidden items.
	#itemNodes: HTMLElement[] = [];
	#resizeObserver: ResizeObserver | null = null;
	#hostObserver: MutationObserver | null = null;
	#rebuilding = false;
	#overflowPopover: NeoPopover | null = null;
	// Cached navgroup inside overflowPopover.
	#overflowNavgroup: HTMLElement | null = null;
	// The items the rows were cloned from, in row order, and their markup.
	#overflowItems: HTMLElement[] = [];
	#overflowItemsKey: string | null = null;
	// Cloned boundary separators inserted around the overflow popover.
	#overflowSeparators: HTMLElement[] = [];
	// Boundary-separator clones keyed by their source separator. A fresh
	// cloneNode drops the source's shadow DOM, which means a separator's
	// <neo-icon> re-renders async (1 blank frame); recreating clones on every
	// resize tick leaves the boundary chevrons perpetually blank mid-drag.
	// Reusing the cached clone keeps its rendered icon. Cleared on re-capture,
	// when the authored separators (the clone sources) may be new nodes.
	#overflowSepClones = new Map<HTMLElement, HTMLElement>();
	#renderedSnapshot: Node[] = [];
	#lastPartition: string | null = null;
	// The focused element in the overflow popover. A morph and adapt() take the
	// popover out of the page, which blurs it, and adapt() hands focus back.
	#overflowFocus: HTMLElement | null = null;
	#adapting = false;

	constructor() {
		super();
		this.#slot = attachSlotRoot(this);
	}

	connectedCallback() {
		this.#syncHostAttrs();
		this.#hostAttrObserver = observeManagedAttrs(this, ["role", "aria-label"], this.#syncHostAttrs);

		this.#captureChildren();
		this.#adapt();

		// Self catches shrinking; an ancestor catches growing. When
		// collapsed, our own width doesn't change as the container gains
		// room. The ancestor must generate a box. A `display:contents`
		// wrapper produces none and a ResizeObserver on it never fires;
		// climb past them.
		this.#resizeObserver = new ResizeObserver(() => this.#adapt());
		this.#resizeObserver.observe(this);
		const growthAncestor = this.#growthAncestor();
		if (growthAncestor) {
			this.#resizeObserver.observe(growthAncestor);
		}

		// Detect a Datastar fat-morph reinstating authored items fresh. New
		// children render at once, before the next paint; the adapt then
		// collapses the ones that don't fit.
		this.#hostObserver = new MutationObserver(() => {
			assignChildren(this, this.#slot, this.#hidden);
			this.#checkForReset();
		});
		this.#hostObserver.observe(this, { childList: true });

		this.addEventListener("focusin", this.#onOverflowFocusIn);
		this.addEventListener("focusout", this.#onOverflowFocusOut);
	}

	disconnectedCallback() {
		this.#resizeObserver?.disconnect();
		this.#resizeObserver = null;
		this.#hostObserver?.disconnect();
		this.#hostObserver = null;
		this.#hostAttrObserver?.disconnect();
		this.#hostAttrObserver = null;
		this.removeEventListener("focusin", this.#onOverflowFocusIn);
		this.removeEventListener("focusout", this.#onOverflowFocusOut);
		this.#overflowFocus = null;
	}

	attributeChangedCallback(name: PopoverAttr | typeof ATTR_MORE_LABEL) {
		if (name === ATTR_MORE_LABEL) {
			this.#syncMoreLabel();
			return;
		}
		if (!this.#overflowPopover) return;
		this.#syncOverflowPopoverAttr(this.#overflowPopover, name);
	}

	#syncHostAttrs = () => {
		if (!this.hasAttribute("role")) this.setAttribute("role", "navigation");
		if (!this.hasAttribute("aria-label")) this.setAttribute("aria-label", "Breadcrumb");
	};

	#syncMoreLabel() {
		this.#overflowTrigger()?.setAttribute("aria-label", labelAttr(this, ATTR_MORE_LABEL, "Show hidden breadcrumbs"));
	}

	// Nearest ancestor that generates a layout box. `display:contents`
	// ancestors produce no box (a ResizeObserver on them never fires) and
	// can't report the available width growing. Skip them.
	#growthAncestor(): Element | null {
		let el = this.parentElement;
		while (el && getComputedStyle(el).display === "contents") {
			el = el.parentElement;
		}
		return el;
	}

	#checkForReset() {
		if (this.#rebuilding) return;
		if (!this.#divergedFromSnapshot()) return;
		this.#rebuilding = true;
		try {
			this.#captureChildren();
			this.#adapt();
		} finally {
			this.#rebuilding = false;
		}
	}

	#overflowTrigger(): HTMLElement | null {
		return this.#overflowPopover?.querySelector<HTMLElement>("[data-neo-popover-trigger]") ?? null;
	}

	#restoreOverflowFocus() {
		if (!this.#overflowFocus) return;
		const popover = this.#overflowPopover;
		const active = document.activeElement;
		// An open popover focuses its first row when it returns.
		if (active && active !== document.body && !popover?.contains(active)) return;
		// WebKit keeps focus on a row of a closed popover.
		const target = popover?.hasAttribute("open") ? this.#overflowFocus : this.#overflowTrigger();
		if (target !== active) target?.focus({ preventScroll: true });
	}

	#onOverflowFocusIn = (e: FocusEvent) => {
		if (this.#adapting) return;
		const target = e.target as HTMLElement;
		this.#overflowFocus = this.#overflowPopover?.contains(target) ? target : null;
	};

	#onOverflowFocusOut = (e: FocusEvent) => {
		if (this.#adapting) return;
		const next = e.relatedTarget as Node | null;
		if (next && this.#overflowPopover?.contains(next)) return;
		if (next) {
			this.#overflowFocus = null;
			return;
		}
		// A blur to nothing is a click-away or Escape,
		// unless a morph took the popover out of the page.
		queueMicrotask(() => {
			const popover = this.#overflowPopover;
			if (popover?.isConnected && !popover.contains(document.activeElement)) this.#overflowFocus = null;
		});
	};

	#divergedFromSnapshot(): boolean {
		const live = this.children;
		if (live.length !== this.#renderedSnapshot.length) return true;
		for (let i = 0; i < live.length; i++) {
			if (live[i] !== this.#renderedSnapshot[i]) return true;
		}
		return false;
	}

	// Snapshot authored children, ignoring our generated popover/seps so
	// re-capture rebuilds against freshly authored nodes only.
	#captureChildren() {
		// Drop stale clones, because on a re-capture the authored separators
		// they were cloned from may be new nodes (e.g. after a fat morph).
		this.#overflowSepClones.clear();
		this.#trailNodes = Array.from(this.children).filter((c) => {
			const el = c as HTMLElement;
			return !el.hasAttribute("data-neo-breadcrumb-menu") && !el.hasAttribute("data-neo-breadcrumb-generated-sep");
		}) as HTMLElement[];
		this.#itemNodes = this.#trailNodes.filter((el) => !el.hasAttribute("data-neo-breadcrumb-sep"));
		for (const node of this.#hidden) {
			if (node.parentNode !== this) this.#hidden.delete(node);
		}
	}

	#setHidden(node: HTMLElement, hidden: boolean) {
		if (hidden) this.#hidden.add(node);
		else this.#hidden.delete(node);
	}

	// Idempotent. Builds once and is reused across adapt / morph cycles so
	// open/focus/scroll state survives. syncOverflowItems replaces the menu
	// rows in place.
	#ensureOverflowMenu(): NeoPopover {
		if (this.#overflowPopover) return this.#overflowPopover;
		const popover = document.createElement("neo-popover") as NeoPopover;
		popover.setAttribute("data-neo-breadcrumb-menu", "");
		for (const attr of POPOVER_ATTRS) {
			this.#syncOverflowPopoverAttr(popover, attr);
		}

		const trigger = document.createElement("neo-button");
		trigger.setAttribute("data-neo-popover-trigger", "");
		const icon = document.createElement("neo-icon");
		icon.setAttribute("name", "more-horizontal");
		trigger.appendChild(icon);
		popover.appendChild(trigger);

		const content = document.createElement("div");
		content.setAttribute("data-neo-popover-content", "");

		const navgroup = document.createElement("neo-navgroup");
		navgroup.setAttribute("orientation", "vertical");
		navgroup.setAttribute("wrap", "");
		navgroup.setAttribute("role", "menu");

		content.appendChild(navgroup);
		popover.appendChild(content);

		this.#overflowPopover = popover;
		this.#overflowNavgroup = navgroup;
		this.#syncMoreLabel();
		return popover;
	}

	// Keeps the rows and their state when the hidden items are unchanged.
	// Otherwise focus moves to the new row of the same item, or to the row in
	// its place when the item is no longer hidden.
	#syncOverflowItems() {
		const navgroup = this.#overflowNavgroup;
		if (!navgroup) return;
		const items = this.#itemNodes.filter((item) => this.#hidden.has(item));
		const key = items.map((item) => item.outerHTML).join("");
		const oldItems = this.#overflowItems;
		this.#overflowItems = items;
		if (key === this.#overflowItemsKey) return;
		this.#overflowItemsKey = key;
		const focus = this.#overflowFocus;
		const oldRow = focus ? Array.from(navgroup.children).findIndex((row) => row.contains(focus)) : -1;
		navgroup.replaceChildren();
		for (const item of items) {
			const clone = item.cloneNode(true) as HTMLElement;
			clone.setAttribute("data-neo-navgroup-item", "");
			clone.setAttribute("role", "menuitem");
			clone.removeAttribute("aria-current");
			navgroup.appendChild(clone);
		}
		if (oldRow >= 0) {
			const newRow = items.indexOf(oldItems[oldRow]);
			const row = navgroup.children[newRow >= 0 ? newRow : Math.min(oldRow, items.length - 1)];
			this.#overflowFocus = row as HTMLElement;
		}
	}

	#syncOverflowPopoverAttr(popover: HTMLElement, attr: PopoverAttr) {
		if (BOOLEAN_POPOVER_ATTRS.has(attr)) {
			if (this.hasAttribute(attr)) popover.setAttribute(attr, "");
			else popover.removeAttribute(attr);
			return;
		}
		const value = this.getAttribute(attr);
		if (value === null) popover.removeAttribute(attr);
		else popover.setAttribute(attr, value);
	}

	#renderFull() {
		// Detach but keep the JS reference, because every adaptInternal()
		// pass calls renderFull, and dropping the instance would lose open /
		// focus / scroll state on each cycle. renderHidden re-attaches it.
		if (this.#overflowPopover) this.#overflowPopover.remove();
		for (const sep of this.#overflowSeparators) sep.remove();
		this.#overflowSeparators = [];
		for (const node of this.#trailNodes) this.#setHidden(node, false);
		assignChildren(this, this.#slot, this.#hidden);
	}

	#separatorBeforeItem(itemIndex: number): HTMLElement | null {
		const item = this.#itemNodes[itemIndex];
		const idx = this.#trailNodes.indexOf(item);
		if (idx > 0) {
			const prev = this.#trailNodes[idx - 1];
			if (prev.hasAttribute("data-neo-breadcrumb-sep")) return prev;
		}
		return null;
	}

	#separatorAfterItem(itemIndex: number): HTMLElement | null {
		const item = this.#itemNodes[itemIndex];
		const idx = this.#trailNodes.indexOf(item);
		if (idx >= 0 && idx < this.#trailNodes.length - 1) {
			const next = this.#trailNodes[idx + 1];
			if (next.hasAttribute("data-neo-breadcrumb-sep")) return next;
		}
		return null;
	}

	#cloneSeparator(source: HTMLElement | null): HTMLElement | null {
		if (!source) return null;
		let clone = this.#overflowSepClones.get(source);
		if (!clone) {
			clone = source.cloneNode(true) as HTMLElement;
			clone.setAttribute("data-neo-breadcrumb-generated-sep", "");
			this.#overflowSepClones.set(source, clone);
		}
		return clone;
	}

	// Hide items[hiddenStart..hiddenEnd) and the separators touching
	// that run; insert the overflow popover with cloned boundary
	// separators at the run's original position.
	#renderHidden(hiddenStart: number, hiddenEnd: number) {
		const items = this.#itemNodes;
		const n = items.length;
		if (hiddenStart >= hiddenEnd) {
			this.#renderFull();
			return;
		}
		const itemHidden = new Array(n).fill(false);
		for (let i = hiddenStart; i < hiddenEnd; i++) itemHidden[i] = true;

		let curItem = 0;
		let prevItem = -1;
		for (const node of this.#trailNodes) {
			if (node.hasAttribute("data-neo-breadcrumb-sep")) {
				const next = curItem;
				const touchesHidden = (prevItem >= 0 && itemHidden[prevItem]) || (next < n && itemHidden[next]);
				this.#setHidden(node, touchesHidden);
			} else {
				this.#setHidden(node, itemHidden[curItem]);
				prevItem = curItem;
				curItem++;
			}
		}

		for (const sep of this.#overflowSeparators) sep.remove();
		this.#overflowSeparators = [];

		// A single popover for the host's lifetime; may be detached
		// (renderFull ran, or a morph stripped it) and is attached again
		// below.
		const popover = this.#ensureOverflowMenu();
		if (this.contains(popover)) popover.remove();
		const before = this.#cloneSeparator(hiddenStart > 0 ? this.#separatorAfterItem(hiddenStart - 1) : null);
		const after = this.#cloneSeparator(hiddenEnd < n ? this.#separatorBeforeItem(hiddenEnd) : null);
		this.#overflowSeparators = [before, after].filter((sep): sep is HTMLElement => sep !== null);

		const anchor = items[hiddenStart];
		const spot = new Text();
		if (before) this.insertBefore(before, anchor);
		this.insertBefore(spot, anchor);
		if (after) this.insertBefore(after, anchor);
		// Assigned before it is inserted, the popover renders as it connects.
		// An open one measures its trigger and restores its focus right then.
		this.#slot.assign(...slottables(this, this.#hidden).map((node) => (node === spot ? popover : node)));
		spot.replaceWith(popover);
	}

	#adapt() {
		this.#adapting = true;
		try {
			this.#adaptInternal();
			if (this.#overflowPopover?.isConnected) {
				// After the last pass, because each one hides another set of items.
				this.#syncOverflowItems();
				this.#restoreOverflowFocus();
			} else {
				// Left open, it would open again and take focus when the trail collapses later.
				this.#overflowPopover?.hide();
				this.#overflowFocus = null;
			}
		} finally {
			this.#adapting = false;
			this.#renderedSnapshot = Array.from(this.children);
		}
		this.#emitChange();
	}

	// adapt() runs on every resize/mutation; dedupe so listeners get an
	// event only when the visible/collapsed split actually changed.
	#emitChange() {
		const shown: string[] = [];
		const hidden: string[] = [];
		for (const item of this.#itemNodes) {
			const id = breadcrumbId(item);
			if (id === null) continue;
			const collapsed = this.#hidden.has(item);
			(collapsed ? hidden : shown).push(id);
		}
		const signature = JSON.stringify([shown, hidden]);
		if (signature === this.#lastPartition) return;
		this.#lastPartition = signature;
		this.dispatchEvent(
			new CustomEvent("neo-breadcrumb-change", {
				bubbles: true,
				detail: { shown, hidden },
			}),
		);
	}

	// Pick the densest layout that fits in clientWidth. Start full so
	// flex reveals the parent's true available width (a collapsed
	// host's clientWidth is tied to its tiny content), then iterate
	// toward "menu + last", stopping at the first config that fits.
	#adaptInternal() {
		const n = this.#itemNodes.length;
		if (n <= 1) {
			this.#renderFull();
			return;
		}

		this.#renderFull();
		if (!this.clientWidth) return;
		if (this.scrollWidth <= this.clientWidth) return;

		// Collapsed configs (head + popover + tail), preferring more tail
		// visible. Need n >= 3 for a non-trivial menu.
		if (n >= 3) {
			for (let tail = n - 2; tail >= 1; tail--) {
				this.#renderHidden(1, n - tail);
				if (this.scrollWidth <= this.clientWidth) return;
			}
		}

		this.#renderHidden(0, n - 1);
	}
}

// null means untrackable and omitted from the change event.
function breadcrumbId(item: HTMLElement): string | null {
	return item.id || null;
}

if (!customElements.get("neo-breadcrumb")) {
	customElements.define("neo-breadcrumb", NeoBreadcrumb);
}
