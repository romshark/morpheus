// The chevron and animation-wrapper markup lives in shadow so a fat morph
// reaching the host can't strip it; manual slot assignment projects the
// label and nested items without a slot= in light DOM, which a morph would
// reconcile away.

import { boolCommand } from "../command";
import { logicalArrow } from "../direction";
import { observeManagedAttrs, setAttrIfChanged } from "../neo-morph-resilient";
import "../print-slots";

const ITEM_ARIA = ["role", "tabindex", "aria-expanded"];

const TREE_TEMPLATE = document.createElement("template");
TREE_TEMPLATE.innerHTML = `<slot></slot>`;

const ITEM_TEMPLATE = document.createElement("template");
// Shadow CSS notes, kept out of the template string so the minifier drops
// them from the bundle. Anchored by selector:
// - :host([expanded]) [data-neo-tree-chevron]:not(.has-user-icon): default
//   chevron rotates 90deg on expand. Skipped when the author slots a custom
//   icon; rotating a folder/file icon looks wrong. Authors who want their
//   icon to swap on expand can target
//   :host([expanded]) ::slotted([slot="icon"]) themselves.
// - :host(:dir(rtl)) [data-neo-tree-chevron]: right to left the chevron
//   points left and turns the other way to point down.
// - The chevron span + animation wrapper are hidden via inline style on the
//   shadow elements; #assignSlots toggles them.
// - [data-neo-tree-children]: animation wrapper, the grid 0fr -> 1fr trick.
ITEM_TEMPLATE.innerHTML = `
<style>
  :host { display: block; outline: none; }
  [data-neo-tree-row] {
    display: flex;
    align-items: center;
    gap: var(--neo-tree-row-gap, 0.5rem);
    padding: calc(var(--page-spacing, 0.25rem) * 1.25) calc(var(--page-spacing, 0.25rem) * 2);
    cursor: pointer;
    border-radius: var(--page-radius, 0.25rem);
    user-select: none;
    -webkit-user-select: none;
    color: var(--page-fg);
    transition: background-color
      var(--neo-duration-hover, calc(120ms * var(--neo-duration-scale, 1)))
      var(--neo-easing, ease);
  }
  [data-neo-tree-row]:hover {
    background: rgba(127, 127, 127, 0.12);
  }
  :host(:focus-visible) [data-neo-tree-row] {
    outline: var(--neo-focus-ring-width) solid var(--neo-focus-ring);
    outline-offset: calc(-1 * var(--neo-focus-ring-width));
  }
  [data-neo-tree-chevron] {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    width: var(--neo-tree-chevron-size, 0.85rem);
    height: var(--neo-tree-chevron-size, 0.85rem);
    color: var(--muted);
    transition: transform
      var(--neo-tree-duration, calc(200ms * var(--neo-duration-scale, 1)))
      var(--neo-easing, ease);
  }
  [data-neo-tree-chevron] neo-icon {
    --neo-icon-size: var(--neo-tree-chevron-size, 0.85rem);
    display: inline-flex;
    width: 100%;
    height: 100%;
  }
  :host([expanded]) [data-neo-tree-chevron]:not(.has-user-icon) {
    transform: rotate(90deg);
  }
  :host(:dir(rtl)) [data-neo-tree-chevron]:not(.has-user-icon) neo-icon {
    transform: scaleX(-1);
  }
  :host(:dir(rtl)[expanded]) [data-neo-tree-chevron]:not(.has-user-icon) {
    transform: rotate(-90deg);
  }
  [data-neo-tree-children] {
    display: grid;
    grid-template-rows: 0fr;
    padding-inline-start: calc(var(--page-spacing, 0.25rem) * 5);
    transition: grid-template-rows
      var(--neo-tree-duration, calc(200ms * var(--neo-duration-scale, 1)))
      var(--neo-easing, ease);
  }
  :host([expanded]) [data-neo-tree-children] {
    grid-template-rows: 1fr;
  }
  [data-neo-tree-children-inner] {
    overflow: hidden;
    min-height: 0;
  }
  @media print {
    [data-neo-tree-children] {
      display: block;
      grid-template-rows: none;
      transition: none;
    }
    :host(:not([expanded])) [data-neo-tree-children] {
      display: none;
    }
    [data-neo-tree-children-inner] {
      overflow: visible;
      min-height: auto;
    }
  }
</style>
<div data-neo-tree-row part="row">
  <span data-neo-tree-chevron aria-hidden="true">
    <slot name="icon">
      <neo-icon name="chevron-right"></neo-icon>
    </slot>
  </span>
  <slot name="label"></slot>
</div>
<div data-neo-tree-children role="group" part="children">
  <div data-neo-tree-children-inner>
    <slot name="children"></slot>
  </div>
</div>
`;

export class NeoTree extends HTMLElement {
	#observer: MutationObserver | null = null;
	#roleObserver: MutationObserver | null = null;
	// Item that last held focus, for restoration after a morph or a collapse.
	#focusedItem: HTMLElement | null = null;

	constructor() {
		super();
		const root = this.attachShadow({ mode: "open" });
		root.appendChild(TREE_TEMPLATE.content.cloneNode(true));
	}

	connectedCallback() {
		this.#syncRole();
		this.#roleObserver = observeManagedAttrs(this, ["role"], this.#syncRole);
		this.addEventListener("keydown", this.#onKeyDown);
		this.addEventListener("focusin", this.#onFocusIn);
		this.addEventListener("focusout", this.#onFocusOut);
		queueMicrotask(() => this.#ensureEntry());
		// The roving tabindex is kit-set and absent from SSR. A fat morph
		// strips it (leaving no tab stop) and blurs a focused item to <body>.
		// connectedCallback runs once; re-establish a tab stop and reseat focus
		// after every morph. A collapse can hide both, which `expanded` reports.
		// The observer settles even though the callbacks write tabindex
		// themselves because they are idempotent.
		this.#observer = new MutationObserver(() => {
			this.#ensureEntry();
			this.#restoreFocusIfLost();
		});
		this.#observer.observe(this, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["tabindex", "expanded"],
		});
	}

	disconnectedCallback() {
		this.removeEventListener("keydown", this.#onKeyDown);
		this.removeEventListener("focusin", this.#onFocusIn);
		this.removeEventListener("focusout", this.#onFocusOut);
		this.#observer?.disconnect();
		this.#observer = null;
		this.#roleObserver?.disconnect();
		this.#roleObserver = null;
	}

	#syncRole = () => {
		if (!this.hasAttribute("role")) this.setAttribute("role", "tree");
	};

	// Keep the tab stop on a visible item: the current one, the focused one if a
	// morph stripped its tabindex, the collapsed item that hides it, or the first.
	#ensureEntry() {
		const items = this.#allItems();
		if (items.length === 0) return;
		const stop = items.find((it) => it.tabIndex === 0);
		const last = stop ?? items.find((it) => it === this.#focusedItem);
		const entry = last ? visibleEntry(last, this) : (visibleItems(this)[0] ?? items[0]);
		if (entry === stop) return;
		if (stop) stop.tabIndex = -1;
		entry.tabIndex = 0;
	}

	// Reseat focus after a morph stripped the tabindex of #focusedItem or
	// replaced it (found by id), blurring it to <body>, or after a collapse hid
	// it. Drops the target when it can't take focus so a later patch can't grab it.
	#restoreFocusIfLost() {
		const last = this.#focusedItem;
		if (!last) return;
		const ae = document.activeElement;
		const within = this.contains(ae);
		if (!within && ae && ae !== document.body) return;
		const item = this.contains(last) ? last : this.#itemById(last.id);
		if (!item) {
			this.#focusedItem = null;
			return;
		}
		if (item !== last) {
			// The parent slots the replacement in its own observer, which can run
			// after this one, and an unslotted item can't take focus.
			this.#focusedItem = item;
			queueMicrotask(() => this.#restoreFocusIfLost());
			return;
		}
		const entry = visibleEntry(item, this);
		if (within && entry === item) return;
		// Written only when missing. An unconditional write re-fires the observer
		// forever if the entry can't take focus.
		if (!entry.hasAttribute("tabindex")) entry.tabIndex = -1;
		entry.focus();
		if (document.activeElement !== entry) this.#focusedItem = null;
	}

	#itemById(id: string): HTMLElement | null {
		return id ? this.querySelector<HTMLElement>(`neo-tree-item[id="${CSS.escape(id)}"]`) : null;
	}

	#allItems(): HTMLElement[] {
		return Array.from(this.querySelectorAll<HTMLElement>("neo-tree-item"));
	}

	#onFocusIn = (e: FocusEvent) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;
		const item = target.closest<HTMLElement>("neo-tree-item");
		if (!item || !this.contains(item)) return;
		this.#focusedItem = item;
		for (const it of this.#allItems()) {
			it.tabIndex = it === item ? 0 : -1;
		}
	};

	#onFocusOut = (e: FocusEvent) => {
		const next = e.relatedTarget as Node | null;
		if (next && this.contains(next)) return;
		if (next) {
			this.#focusedItem = null;
			return;
		}
		// A blur to nothing comes from a morph strip (the observer reseats
		// focus first, same microtask checkpoint) or a real click-away. Drop
		// the target only if focus is still gone after the observer ran. A
		// removed item is left to the observer, which runs later in that case.
		queueMicrotask(() => {
			if (this.contains(document.activeElement)) return;
			if (!this.contains(this.#focusedItem)) return;
			this.#focusedItem = null;
		});
	};

	#onKeyDown = (e: KeyboardEvent) => {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
		const active = document.activeElement;
		if (!(active instanceof HTMLElement)) return;
		if (active.tagName !== "NEO-TREE-ITEM") return;
		if (!this.contains(active)) return;
		const item = active;

		let target: HTMLElement | null = null;

		switch (logicalArrow(this, e.key)) {
			case "ArrowDown":
				target = nextVisible(item, this);
				break;
			case "ArrowUp":
				target = prevVisible(item, this);
				break;
			case "ArrowRight":
				if (!hasSubtree(item)) return;
				if (!item.hasAttribute("expanded")) {
					e.preventDefault();
					setExpanded(item, true);
					return;
				}
				target = firstChildItem(item);
				break;
			case "ArrowLeft":
				if (item.hasAttribute("expanded")) {
					e.preventDefault();
					setExpanded(item, false);
					return;
				}
				target = parentItem(item, this);
				break;
			case "Home":
				target = visibleItems(this)[0] ?? null;
				break;
			case "End": {
				const all = visibleItems(this);
				target = all[all.length - 1] ?? null;
				break;
			}
			default:
				return;
		}

		if (target && target !== item) {
			e.preventDefault();
			target.focus();
		}
	};
}

export class NeoTreeItem extends HTMLElement {
	static readonly observedAttributes = ["expanded"];

	#labelSlot: HTMLSlotElement;
	#iconSlot: HTMLSlotElement;
	#childrenSlot: HTMLSlotElement;
	#childrenWrapper: HTMLElement;
	#chevron: HTMLElement;
	#row: HTMLElement;
	#childObserver: MutationObserver | null = null;
	#ariaObserver: MutationObserver | null = null;
	#branch = false;
	// Expanded intent; `expanded` reflects it (see command). Survives a morph
	// that strips the attribute so a fat morph omitting `expanded` can't
	// collapse an open node.
	#expandedIntent = false;
	#reflectingExpanded = false;

	constructor() {
		super();
		const root = this.attachShadow({ mode: "open", slotAssignment: "manual" });
		root.appendChild(ITEM_TEMPLATE.content.cloneNode(true));
		this.#labelSlot = root.querySelector<HTMLSlotElement>('slot[name="label"]')!;
		this.#iconSlot = root.querySelector<HTMLSlotElement>('slot[name="icon"]')!;
		this.#childrenSlot = root.querySelector<HTMLSlotElement>('slot[name="children"]')!;
		this.#childrenWrapper = root.querySelector<HTMLElement>("[data-neo-tree-children]")!;
		this.#chevron = root.querySelector<HTMLElement>("[data-neo-tree-chevron]")!;
		this.#row = root.querySelector<HTMLElement>("[data-neo-tree-row]")!;
	}

	connectedCallback() {
		// Explicit expanded / expanded="false" commands intent; absent keeps it.
		const cmd = boolCommand(this, "expanded");
		if (cmd !== null) this.#expandedIntent = cmd;
		this.#reflectExpanded();
		if (!this.#childObserver) {
			// Morph may replace direct children wholesale;
			// re-run slot assignment on every childList change.
			this.#childObserver = new MutationObserver(() => this.#assignSlots());
			this.#childObserver.observe(this, { childList: true });
			this.#ariaObserver = observeManagedAttrs(this, ITEM_ARIA, () => this.#syncAria());
			// Click delegation lives on the shadow row, not the host.
			// A click on the chevron (in shadow) would be retargeted to the
			// host at the shadow boundary, and a host-level listener can't
			// tell it apart from a click outside the row; binding to the
			// row makes the chevron + padding + slotted label a single click
			// surface and lets us use composedPath() to gate on author controls.
			this.#row.addEventListener("click", this.#onClick);
			this.addEventListener("keydown", this.#onKeyDown);
		}
		this.#assignSlots();
	}

	disconnectedCallback() {
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.#ariaObserver?.disconnect();
		this.#ariaObserver = null;
		this.#row.removeEventListener("click", this.#onClick);
		this.removeEventListener("keydown", this.#onKeyDown);
	}

	attributeChangedCallback() {
		if (this.#reflectingExpanded) return;
		const cmd = boolCommand(this, "expanded");
		if (cmd !== null) this.#expandedIntent = cmd;
		// Absent re-asserts intent for the [expanded] CSS;
		// explicit normalizes the "true"/"false" form to bare / removed.
		this.#reflectExpanded();
	}

	// Expand or collapse this item. Idempotent; fires the toggle event.
	setExpanded(value: boolean): void {
		if (this.#expandedIntent === value) return;
		this.#expandedIntent = value;
		this.#reflectExpanded();
		this.dispatchEvent(
			new CustomEvent("neo-tree-item-toggle", {
				bubbles: true,
				detail: { expanded: value, id: this.id, item: this },
			}),
		);
	}

	// State -> attribute, guarded so it isn't read back as a command.
	// The bare `expanded` attribute stays in sync with intent, which lets the
	// keyboard-nav and visibility helpers keep reading hasAttribute("expanded").
	#reflectExpanded() {
		this.#reflectingExpanded = true;
		try {
			if (this.#expandedIntent) {
				if (this.getAttribute("expanded") !== "") this.setAttribute("expanded", "");
			} else if (this.hasAttribute("expanded")) {
				this.removeAttribute("expanded");
			}
		} finally {
			this.#reflectingExpanded = false;
		}
		this.#syncAria();
	}

	// True when at least 1 child <neo-tree-item> is assigned.
	hasSubtree(): boolean {
		return this.#branch;
	}

	// Sort light-DOM children into the label / icon / children slots
	// and refresh branch-derived state.
	#assignSlots() {
		let label: HTMLElement | null = null;
		let icon: HTMLElement | null = null;
		const items: HTMLElement[] = [];
		for (const child of Array.from(this.children)) {
			if (!(child instanceof HTMLElement)) continue;
			if (child.tagName === "NEO-TREE-ITEM") {
				items.push(child);
				continue;
			}
			if (!icon && child.getAttribute("slot") === "icon") {
				icon = child;
				continue;
			}
			if (!label && child.matches("[data-neo-tree-label]")) {
				label = child;
			}
		}
		this.#labelSlot.assign(...(label ? [label] : []));
		this.#iconSlot.assign(...(icon ? [icon] : []));
		this.#childrenSlot.assign(...items);
		this.#branch = items.length > 0;
		const hasUserIcon = icon !== null;
		// Show the chevron span when there's anything to show, which is a
		// branch (default chevron) or an author-supplied icon (even on leaves).
		// Inline style on shadow elements because host attributes get stripped
		// by morph (source HTML doesn't carry them) and a `hidden`
		// attribute is outranked by our `display:inline-flex` rule.
		this.#chevron.style.display = this.#branch || hasUserIcon ? "" : "none";
		this.#childrenWrapper.style.display = this.#branch ? "" : "none";
		// Custom icon -> suppress the 90deg rotation on expand;
		// the class gates the shadow CSS rule.
		this.#chevron.classList.toggle("has-user-icon", hasUserIcon);
		this.#syncAria();
	}

	#syncAria() {
		if (!this.hasAttribute("role")) this.setAttribute("role", "treeitem");
		if (!this.hasAttribute("tabindex")) this.tabIndex = -1;
		if (this.#branch) {
			setAttrIfChanged(this, "aria-expanded", String(this.hasAttribute("expanded")));
		} else {
			this.removeAttribute("aria-expanded");
		}
		this.#childrenWrapper.toggleAttribute("inert", this.#branch && !this.hasAttribute("expanded"));
	}

	#onClick = (e: MouseEvent) => {
		if (e.defaultPrevented) return;
		// Walk composedPath from the click target up to the shadow row.
		// Any author-supplied interactive control between them (buttons /
		// links / form fields inside the slotted label) claims the click.
		// Once we cross the row we stop; ancestors above the row aren't part of it.
		const path = e.composedPath();
		for (const node of path) {
			if (node === this.#row) break;
			if (!(node instanceof Element)) continue;
			if (
				node.matches(
					"button, a, [role='button'], input, select, textarea, " + "neo-button, neo-checkbox, [role='checkbox']",
				)
			)
				return;
		}
		if (this.#branch) this.setExpanded(!this.hasAttribute("expanded"));
		this.focus();
	};

	#onKeyDown = (e: KeyboardEvent) => {
		if (e.target !== this) return;
		if (e.key === "Enter" || e.key === " ") {
			if (!this.#branch) return;
			e.preventDefault();
			if (!e.repeat) this.setExpanded(!this.hasAttribute("expanded"));
		}
	};
}

function visibleItems(root: HTMLElement): HTMLElement[] {
	const result: HTMLElement[] = [];
	const walk = (parent: Element) => {
		for (const item of childItems(parent)) {
			result.push(item);
			if (item.hasAttribute("expanded")) walk(item);
		}
	};
	walk(root);
	return result;
}

// The item itself, or the outermost collapsed ancestor that hides it.
function visibleEntry(item: HTMLElement, root: HTMLElement): HTMLElement {
	let entry = item;
	for (let p = parentItem(item, root); p; p = parentItem(p, root)) {
		if (!p.hasAttribute("expanded")) entry = p;
	}
	return entry;
}

function nextVisible(item: HTMLElement, root: HTMLElement): HTMLElement | null {
	if (item.hasAttribute("expanded")) {
		const first = firstChildItem(item);
		if (first) return first;
	}
	let node: HTMLElement | null = item;
	while (node) {
		const sib = nextSiblingItem(node);
		if (sib) return sib;
		node = parentItem(node, root);
	}
	return null;
}

function prevVisible(item: HTMLElement, root: HTMLElement): HTMLElement | null {
	const sib = prevSiblingItem(item);
	if (sib) {
		let node = sib;
		while (node.hasAttribute("expanded")) {
			const last = lastChildItem(node);
			if (!last) break;
			node = last;
		}
		return node;
	}
	return parentItem(item, root);
}

// Direct child <neo-tree-item>s. Nested items are direct light-DOM
// children of their parent <neo-tree-item>; the grouping wrapper lives
// in the shadow root, not in light DOM between them.
function childItems(parent: Element): HTMLElement[] {
	const out: HTMLElement[] = [];
	for (const c of Array.from(parent.children)) {
		if (c.tagName === "NEO-TREE-ITEM") out.push(c as HTMLElement);
	}
	return out;
}

function firstChildItem(item: HTMLElement): HTMLElement | null {
	return childItems(item)[0] ?? null;
}

function lastChildItem(item: HTMLElement): HTMLElement | null {
	const list = childItems(item);
	return list[list.length - 1] ?? null;
}

function nextSiblingItem(item: HTMLElement): HTMLElement | null {
	let n: Element | null = item.nextElementSibling;
	while (n) {
		if (n.tagName === "NEO-TREE-ITEM") return n as HTMLElement;
		n = n.nextElementSibling;
	}
	return null;
}

function prevSiblingItem(item: HTMLElement): HTMLElement | null {
	let n: Element | null = item.previousElementSibling;
	while (n) {
		if (n.tagName === "NEO-TREE-ITEM") return n as HTMLElement;
		n = n.previousElementSibling;
	}
	return null;
}

function parentItem(item: HTMLElement, stopAt?: HTMLElement): HTMLElement | null {
	let p: Element | null = item.parentElement;
	while (p) {
		if (stopAt && p === stopAt) return null;
		if (p.tagName === "NEO-TREE-ITEM") return p as HTMLElement;
		p = p.parentElement;
	}
	return null;
}

function hasSubtree(item: HTMLElement): boolean {
	const x = item as { hasSubtree?: () => boolean };
	if (typeof x.hasSubtree === "function") return x.hasSubtree();
	return firstChildItem(item) !== null;
}

function setExpanded(item: HTMLElement, value: boolean): void {
	const x = item as { setExpanded?: (v: boolean) => void };
	if (typeof x.setExpanded === "function") x.setExpanded(value);
	else item.toggleAttribute("expanded", value);
}

if (!customElements.get("neo-tree")) {
	customElements.define("neo-tree", NeoTree);
}
if (!customElements.get("neo-tree-item")) {
	customElements.define("neo-tree-item", NeoTreeItem);
}
