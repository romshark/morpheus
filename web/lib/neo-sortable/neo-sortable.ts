// Items stay in light DOM (the morph reconciles them). The drag placeholder is
// light-DOM because it must occupy a flow slot, but it's transient (pointerdown to drop).
// External patch animations require prepareReorderPatch() pre-morph.

import { boolAttr } from "../command";
import { isRTL, logicalArrow } from "../direction";
import { setState } from "../internal-state";
import { announce } from "../live-announcer";
import { setAttrIfChanged } from "../neo-morph-resilient";
import { flatParent } from "../shadow-utils";

type Orientation = "vertical" | "horizontal" | "grid";

// How much external light-DOM change an in-flight drag survives. Each
// level is a superset of the one before it.
type MorphTolerance = "none" | "reorder" | "content" | "all";

// Who owns a completed drop. "local": the drop is final at once, and a
// later patch may reorder it away. "server": the drop is an intent, held
// against patches until the author commits or rolls it back.
type CommitMode = "local" | "server";

// A drop this host holds against incoming patches, keyed by item id.
interface HeldDrop {
	// Index in this host the item is kept at.
	index: number;
	// Where the drag started, for rollbackDrop.
	fromHost: NeoSortable;
	fromIndex: number;
}

// The probes resolve the var() and calc() of the 2 glides for the Web
// Animations API, which takes no CSS values.
const SHADOW_TEMPLATE = document.createElement("template");
SHADOW_TEMPLATE.innerHTML = `
<style>
  :host { display: block; }
  :host([hidden]) { display: none; }
  [data-probe] { transition: transform var(--neo-sortable-move-duration, 180ms) var(--neo-easing, ease); }
  [data-probe="dock"] { transition-duration: var(--neo-sortable-dock-duration, 160ms); }
</style>
<slot></slot>
<i data-probe="move" hidden></i>
<i data-probe="dock" hidden></i>
`;

// overflow-anchor: none on the page while any sortable drags.
// Otherwise a per-patch 1px content-height jitter scrolls the page beneath
// the position:fixed dragged item, which reads as the item creeping.
const ANCHOR_LOCK = new CSSStyleSheet();
ANCHOR_LOCK.replaceSync(":root, body { overflow-anchor: none !important; }");
let anchorLocks = 0;

function lockAnchor(): void {
	if (anchorLocks++ === 0) document.adoptedStyleSheets = [...document.adoptedStyleSheets, ANCHOR_LOCK];
}

function unlockAnchor(): void {
	if (anchorLocks === 0 || --anchorLocks > 0) return;
	document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== ANCHOR_LOCK);
}

const ORIENTATIONS: readonly Orientation[] = ["vertical", "horizontal", "grid"] as const;

const TOLERANCES: readonly MorphTolerance[] = ["none", "reorder", "content", "all"] as const;

const DRAG_THRESHOLD = 4;

// The host that received the current gesture, or null. A grouped drag
// carries the item into peer hosts, which reach the drag through here.
let dragOwner: NeoSortable | null = null;

// The attributes #idOf reads.
const ID_ATTRS: readonly string[] = ["id", "data-neo-sortable-id"];

// Whole-item grips must not steal native control gestures.
const INTERACTIVE =
	"a[href], button, input, select, textarea, label," + " [contenteditable], [data-neo-sortable-nodrag]";

interface DragStart {
	item: HTMLElement;
	// Group member the item currently sits in. Starts as the host that
	// received the gesture and follows the item across the group.
	host: NeoSortable;
	startIndex: number;
	lastIndex: number;
	startOrderEls: HTMLElement[];
	startOrder: string[];
	// Ids of `host` and their trimmed textContent, re-taken on every move to
	// another list and every tolerated morph. Compared against the
	// post-morph state to decide keep-dragging vs abort.
	hostOrder: readonly string[];
	hostContent: ReadonlyMap<string, string>;
}

interface PointerDrag extends DragStart {
	pointerId: number;
	placeholder: HTMLElement;
	proxy: HTMLElement | null;
	pressX: number;
	pressY: number;
	grabX: number;
	grabY: number;
	homeLeft: number;
	homeTop: number;
	// Floating-element size captured at promote; the bounds-clamp uses it.
	w: number;
	h: number;
	// Last float position from #onPointerMove. The reconcile path moves
	// the float to it on the node a no-op morph left in d.item's place.
	lastLeft: number;
	lastTop: number;
	// Latest pointer position. The auto-scroll tick re-runs the hit-test
	// with it after a programmatic scroll slides siblings under an
	// otherwise stationary pointer.
	lastClientX: number;
	lastClientY: number;
	// Scrollable ancestors captured at promote; edge auto-scroll pans
	// them so the lifted item can reach off-screen slots.
	scrollers: HTMLElement[];
	active: boolean;
}

type KeyboardDrag = DragStart;

interface LayoutSnapshot {
	byEl: ReadonlyMap<HTMLElement, { id: string; rect: DOMRectReadOnly }>;
	byId: ReadonlyMap<string, DOMRectReadOnly>;
	order: readonly string[];
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

// Honors the OS setting and the kit's :root[data-pref-reduced-motion].
function reducedMotion(): boolean {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-pref-reduced-motion")
	);
}

function isPointerDrag(drag: PointerDrag | KeyboardDrag): drag is PointerDrag {
	return "pointerId" in drag;
}

export class NeoSortable extends HTMLElement {
	static readonly observedAttributes = ["orientation", "disabled"];

	#pointer: PointerDrag | null = null;
	#autoScrollRaf: number | null = null;
	#keyboard: KeyboardDrag | null = null;
	#childObserver: MutationObserver | null = null;
	// Separate from #childObserver. childList triggers the FLIP/drag-reconcile path;
	// attribute strips just need #syncItems to re-stamp tabindex and ARIA.
	#attrObserver: MutationObserver | null = null;
	// In-flight FLIP glides of the displaced items.
	#flips = new Map<HTMLElement, Animation>();
	// Holds the floating item at the pointer, which keeps the authored
	// item's style attribute untouched.
	#floatAnim: Animation | null = null;
	// The held item's lift styles, see #syncDragSheet.
	#dragSheet = new CSSStyleSheet();
	#dragCss = "";
	#probes: Record<"move" | "dock", HTMLElement>;
	// Grip -> the tabindex the server rendered ("" for none) and the one
	// #syncItems wrote. A value other than the written one is the server's.
	#gripTabindex = new WeakMap<HTMLElement, { authored: string; written: string }>();
	#pendingPatchLayout: LayoutSnapshot | null = null;
	// Drops this host holds against patches, by item id. Only ever
	// non-empty under commit="server".
	#held = new Map<string, HeldDrop>();
	#ownsRole = false;
	// Pointer id of an externally aborted drag. While the button is
	// still down, pointermove is absorbed (preventDefault) so the
	// browser can't grow a native text-selection drag until pointerup.
	#abortedPointerId: number | null = null;
	#scrollAnchorLockDepth = 0;
	// Item id whose grip last held focus. #restoreFocusIfLost re-focuses
	// the grip after morph blurs it to <body>.
	#focusedItemId = "";
	#ready = false;

	#internals: ElementInternals;

	constructor() {
		super();
		this.#internals = this.attachInternals();
		const root = this.attachShadow({ mode: "open" });
		root.appendChild(SHADOW_TEMPLATE.content.cloneNode(true));
		root.adoptedStyleSheets = [this.#dragSheet];
		this.#probes = {
			move: root.querySelector<HTMLElement>('[data-probe="move"]')!,
			dock: root.querySelector<HTMLElement>('[data-probe="dock"]')!,
		};
	}

	// A drag in flight, and whether it is a pointer drag.
	// The grabbing cursor belongs to a pointer reorder only;
	// a keyboard reorder has no pointer to re-cursor.
	#setDragState(kind: "pointer" | "keyboard" | null): void {
		setState(this.#internals, "active", kind !== null);
		setState(this.#internals, "pointer", kind === "pointer");
	}

	// Only the owner clears, and only once both its gesture fields are null.
	#releaseDrag(): void {
		if (dragOwner === this && !this.#pointer && !this.#keyboard) dragOwner = null;
	}

	// Clears the drag from this host and from the one the item ended in.
	#endDragState(host: NeoSortable): void {
		for (const h of new Set<NeoSortable>([this, host])) {
			h.#syncDragSheet();
			h.#setDragState(null);
		}
	}

	connectedCallback() {
		this.#ready = true;
		this.#ownsRole = !this.hasAttribute("role") || this.getAttribute("role") === "list";
		if (this.#ownsRole) this.setAttribute("role", "list");
		this.#syncItems();
		// subtree:true: morph can replace the unkey'd grip span; without it,
		// the new grip never re-runs #syncItems. External FLIP still
		// needs prepareReorderPatch(); post-morph is too late.
		this.#childObserver = new MutationObserver(this.#onChildrenMutated);
		this.#childObserver.observe(this, { childList: true, characterData: true, subtree: true });
		// Morph reconciles JS-set attributes back to source, stripping
		// tabindex/role/ARIA on each pass. Re-stamp via #syncItems;
		// idempotent writes (setAttrIfChanged) settle the observer.
		this.#attrObserver = new MutationObserver(this.#onManagedAttrChanged);
		this.#attrObserver.observe(this, {
			subtree: true,
			attributes: true,
			attributeFilter: [
				"tabindex",
				"role",
				"aria-roledescription",
				"aria-keyshortcuts",
				"aria-disabled",
				"aria-grabbed",
				...ID_ATTRS,
			],
		});
		this.addEventListener("pointerdown", this.#onPointerDown);
		this.addEventListener("keydown", this.#onKeyDown);
		this.addEventListener("focusin", this.#onFocusIn);
		this.addEventListener("focusout", this.#onFocusOut);
	}

	disconnectedCallback() {
		this.#ready = false;
		this.#cancelPointer();
		this.#keyboardCancel();
		// A peer's item can be in this list, which takes it off the page.
		if (dragOwner && this.#pointerHere) dragOwner.#cancelPointer();
		if (dragOwner && this.#keyboardHere) dragOwner.#keyboardCancel();
		this.#held.clear();
		this.#clearFlip();
		this.#syncDragSheet();
		// A sortable disconnected mid-drag must not leave overflow-anchor
		// pinned globally or an auto-scroll frame queued.
		while (this.#scrollAnchorLockDepth > 0) this.#unlockScrollAnchor();
		this.#stopAutoScroll();
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.#attrObserver?.disconnect();
		this.#attrObserver = null;
		this.#pendingPatchLayout = null;
		this.removeEventListener("pointerdown", this.#onPointerDown);
		this.removeEventListener("keydown", this.#onKeyDown);
		this.removeEventListener("focusin", this.#onFocusIn);
		this.removeEventListener("focusout", this.#onFocusOut);
	}

	attributeChangedCallback() {
		if (!this.#ready) return;
		this.#syncItems();
	}

	get order(): string[] {
		return this.#logicalEls().map((el) => this.#idOf(el));
	}

	// Call immediately before a server morph that may reorder children.
	prepareReorderPatch() {
		this.#pendingPatchLayout = this.#snapshotOf(this.#items());
	}

	// Item ids this host is holding at their dropped position, waiting for
	// the server to agree. Empty unless commit="server".
	get heldDrops(): string[] {
		return [...this.#held.keys()];
	}

	// Stop holding: whatever the next patch says about these items stands.
	// No id clears every held drop on this host.
	commitDrop(id?: string): void {
		if (id === undefined) this.#held.clear();
		else this.#held.delete(id);
	}

	// Stop holding and put the item back where its drag started.
	// A patch can't do this when the command never reached the server,
	// which then doesn't know the item moved.
	rollbackDrop(id?: string): void {
		for (const key of id === undefined ? [...this.#held.keys()] : [id]) {
			const held = this.#held.get(key);
			if (!held) continue;
			this.#held.delete(key);
			const item = this.#findInGroup(key);
			if (!item || this.#isDragged(key)) continue;
			this.#relocate(held.fromHost, item, held.fromIndex);
			held.fromHost.#syncItems();
		}
		this.#syncItems();
	}

	get #orientation(): Orientation {
		const v = this.getAttribute("orientation");
		return (ORIENTATIONS as readonly string[]).includes(v ?? "") ? (v as Orientation) : "vertical";
	}

	get #isDisabled(): boolean {
		return boolAttr(this, "disabled", false);
	}

	// unclamped: floating element follows the pointer past the host box.
	// Not "unbounded": Chrome 158's UA sheet hides [unbounded]:not(:unbounded).
	get #isUnclamped(): boolean {
		return boolAttr(this, "unclamped", false);
	}

	get #morphTolerance(): MorphTolerance {
		const v = this.getAttribute("morph-tolerance");
		return (TOLERANCES as readonly string[]).includes(v ?? "") ? (v as MorphTolerance) : "none";
	}

	get #commitMode(): CommitMode {
		return this.getAttribute("commit")?.trim().toLowerCase() === "server" ? "server" : "local";
	}

	// group: non-empty names a set of hosts that exchange items.
	get #groupName(): string {
		return this.getAttribute("group")?.trim() ?? "";
	}

	// Connected hosts with this host's group name, in document order.
	// An ungrouped host is alone.
	#groupHosts(): NeoSortable[] {
		const name = this.#groupName;
		if (!name) return [this];
		const out: NeoSortable[] = [];
		for (const el of document.querySelectorAll("neo-sortable")) {
			if (el instanceof NeoSortable && el.#groupName === name) out.push(el);
		}
		return out.length > 0 ? out : [this];
	}

	// The group hosts that can receive an item.
	#groupMembers(): NeoSortable[] {
		return this.#groupHosts().filter((el) => el === this || !el.#isDisabled);
	}

	#findInGroup(id: string): HTMLElement | null {
		for (const host of this.#groupHosts()) {
			const item = host.#items().find((el) => this.#idOf(el) === id);
			if (item) return item;
		}
		return null;
	}

	// The drag whose item currently sits in this host, own or from a peer.
	get #pointerHere(): PointerDrag | null {
		const d = dragOwner ? dragOwner.#pointer : null;
		return d?.host === this ? d : null;
	}

	get #keyboardHere(): KeyboardDrag | null {
		const k = dragOwner ? dragOwner.#keyboard : null;
		return k?.host === this ? k : null;
	}

	// Whether a drag in any host has the item with this id.
	#isDragged(id: string): boolean {
		if (!dragOwner) return false;
		const drag = dragOwner.#pointer?.active ? dragOwner.#pointer : dragOwner.#keyboard;
		return !!drag && drag.startOrder[drag.startIndex] === id;
	}

	// Name for announcements.
	get #listLabel(): string {
		return this.getAttribute("aria-label")?.trim() || this.id || "list";
	}

	#items(): HTMLElement[] {
		const out: HTMLElement[] = [];
		for (const el of Array.from(this.children)) {
			if (!(el instanceof HTMLElement)) continue;
			if (el instanceof HTMLTemplateElement) continue;
			// data-neo-sortable-ignore: drag placeholder and author-marked
			// siblings opt out of reorder.
			if (el.hasAttribute("data-neo-sortable-ignore")) continue;
			out.push(el);
		}
		return out;
	}

	#logicalEls(): HTMLElement[] {
		const d = this.#pointerHere;
		if (!d?.active) return this.#items();
		if (d.proxy) return this.#items();
		const out: HTMLElement[] = [];
		for (const el of Array.from(this.children)) {
			if (!(el instanceof HTMLElement)) continue;
			if (el === d.item) continue;
			if (el instanceof HTMLTemplateElement) continue;
			if (el === d.placeholder) {
				out.push(d.item);
				continue;
			}
			if (el.hasAttribute("data-neo-sortable-ignore")) continue;
			out.push(el);
		}
		return out;
	}

	#logicalIndex(el: HTMLElement): number {
		return this.#logicalEls().indexOf(el);
	}

	#idOf(el: HTMLElement): string {
		return el.id || el.dataset.neoSortableId || "";
	}

	// Whitespace-normalised textContent, the cross-morph "value"
	// identity for an item even if its DOM node was recreated.
	#contentOf(el: HTMLElement): string {
		let text = el.textContent ?? "";
		// A drag with a proxy puts the placeholder into the held item.
		const ph = this.#pointerHere?.placeholder;
		if (ph?.parentNode === el && ph.hasAttribute("data-neo-sortable-placeholder")) {
			text = Array.from(el.childNodes)
				.filter((n) => n !== ph && n.nodeType !== Node.COMMENT_NODE)
				.map((n) => n.textContent)
				.join("");
		}
		return text.replace(/\s+/g, " ").trim();
	}

	#snapshotContent(items: HTMLElement[]): Map<string, string> {
		const out = new Map<string, string>();
		for (const el of items) {
			const id = this.#idOf(el);
			if (id) out.set(id, this.#contentOf(el));
		}
		return out;
	}

	#gripOf(item: HTMLElement): HTMLElement {
		return item.querySelector<HTMLElement>("[data-neo-sortable-handle]") ?? item;
	}

	// Closest direct child of this sortable, or null.
	#itemContaining(el: Element | null): HTMLElement | null {
		let cur = el as HTMLElement | null;
		while (cur && cur.parentElement !== this) cur = cur.parentElement;
		return cur;
	}

	// Re-focus the grip whose item id matches #focusedItemId if a morph
	// (grip-span replace or tabindex strip) blurred to <body>, or turned
	// the focused item into another one. Called from both observer callbacks.
	#restoreFocusIfLost() {
		if (!this.#focusedItemId) return;
		const ae = document.activeElement;
		const current = this.#itemContaining(ae);
		if (!current && ae && ae !== document.body) return;
		const currentId = current ? this.#idOf(current) : "";
		if (currentId === this.#focusedItemId) return;
		const grip = current && this.#gripOf(current);
		// Focus on another control in the item, like a text input, stays there.
		const onGrip = grip === current ? ae === grip : grip?.contains(ae);
		const item = !current || onGrip ? this.#items().find((el) => this.#idOf(el) === this.#focusedItemId) : undefined;
		// Item patched out. Focus is gone for good; drop the target so a
		// later patch re-adding the same id can't resurrect focus onto it.
		if (!item) {
			this.#focusedItemId = currentId;
			return;
		}
		this.#gripOf(item).focus?.({ preventScroll: true });
	}

	// Idempotent at the attribute level. Writes go through
	// setAttrIfChanged so #attrObserver settles after 1 no-op pass.
	// Same contract as observeManagedAttrs in neo-morph-resilient.ts.
	#syncItems() {
		// Morph strips role="list" from the source on each pass.
		if (this.#ownsRole) setAttrIfChanged(this, "role", "list");
		const disabled = this.#isDisabled;
		if (disabled) setAttrIfChanged(this, "aria-disabled", "true");
		else this.removeAttribute("aria-disabled");

		const items = this.#items();
		const held = this.#keyboardHere?.item ?? null;
		const listSemantics = this.getAttribute("role") === "list";
		for (const item of items) {
			if (item === this.#pointerHere?.placeholder) continue;
			if (listSemantics && !item.hasAttribute("role")) {
				setAttrIfChanged(item, "role", "listitem");
			}
			if (item === held) setAttrIfChanged(item, "aria-grabbed", "true");
			else item.removeAttribute("aria-grabbed");
			const grip = this.#gripOf(item);
			// A handle is a focusable control. As a generic <span> it may not
			// carry the aria-label that names it (axe aria-prohibited-attr).
			if (grip !== item && !grip.hasAttribute("role") && !(grip instanceof HTMLButtonElement)) {
				setAttrIfChanged(grip, "role", "button");
			}
			if (!grip.hasAttribute("aria-roledescription")) {
				setAttrIfChanged(grip, "aria-roledescription", "sortable item");
			}
			// Expose the pick-up shortcut so AT can announce it pre-drag.
			if (!grip.hasAttribute("aria-keyshortcuts")) {
				setAttrIfChanged(grip, "aria-keyshortcuts", "Space Enter");
			}
			// Preserve author tabindex across disabled toggles.
			const known = this.#gripTabindex.get(grip);
			const cur = grip.getAttribute("tabindex") ?? "";
			const authored = known && cur === known.written ? known.authored : cur;
			const want = disabled ? "-1" : authored || "0";
			setAttrIfChanged(grip, "tabindex", want);
			this.#gripTabindex.set(grip, { authored, written: want });
		}
	}

	// The held item's lift styles. An authored item takes no marker,
	// which leaves its position among the slotted children as the selector,
	// and every DOM move of the item or the placeholder rewrites it.
	// !important beats page CSS on the item the way an inline style did.
	#syncDragSheet(): void {
		const d = this.#pointerHere?.active ? this.#pointerHere : null;
		const item = d?.item ?? this.#keyboardHere?.item ?? null;
		let css = "";
		if (item?.parentElement === this) {
			const sel = `::slotted(:nth-child(${Array.prototype.indexOf.call(this.children, item) + 1}))`;
			const decls = ["box-shadow: var(--neo-sortable-drag-ring), var(--neo-sortable-drag-shadow)"];
			if (d?.proxy) {
				decls.push("position: relative", "visibility: hidden");
			} else if (d) {
				decls.push(
					"position: fixed",
					"margin: 0",
					"box-sizing: border-box",
					`width: ${d.w}px`,
					`height: ${d.h}px`,
					`left: ${d.homeLeft}px`,
					`top: ${d.homeTop}px`,
					"z-index: 9999",
					"pointer-events: none",
					"transition: none",
				);
			}
			const body = decls.map((decl) => `${decl} !important`).join("; ");
			css =
				`${sel} { ${body} } ` +
				`@media (forced-colors: active) { ${sel} { outline: 2px solid Highlight !important; outline-offset: -2px !important; } }`;
		}
		if (css === this.#dragCss) return;
		this.#dragCss = css;
		this.#dragSheet.replaceSync(css);
	}

	// Offsets the floating item from its fixed home slot
	// (see #syncDragSheet) to d.lastLeft/d.lastTop.
	#placeFloat(d: PointerDrag): void {
		const t = `translate(${d.lastLeft - d.homeLeft}px, ${d.lastTop - d.homeTop}px)`;
		const frames = [{ transform: t }, { transform: t }];
		const effect = this.#floatAnim?.effect as KeyframeEffect | null | undefined;
		if (effect?.target === d.item) {
			effect.setKeyframes(frames);
			return;
		}
		this.#floatAnim?.cancel();
		this.#floatAnim = d.item.animate(frames, { fill: "forwards" });
	}

	#endFloat(): void {
		this.#floatAnim?.cancel();
		this.#floatAnim = null;
	}

	#announce(msg: string) {
		announce(this, msg);
	}

	// ANCHOR_LOCK for the drag duration. Refcounted so the pointer-abort
	// handoff keeps it locked until pointerup.
	#lockScrollAnchor(): void {
		if (this.#scrollAnchorLockDepth++ > 0) return;
		lockAnchor();
	}

	#unlockScrollAnchor(): void {
		if (this.#scrollAnchorLockDepth === 0) return;
		if (--this.#scrollAnchorLockDepth > 0) return;
		unlockAnchor();
	}

	#snapshotOf(items: HTMLElement[], settled = false): LayoutSnapshot {
		const byEl = new Map<HTMLElement, { id: string; rect: DOMRectReadOnly }>();
		const byId = new Map<string, DOMRectReadOnly>();
		const order: string[] = [];
		for (const el of items) {
			const rect = this.#pageRect(settled ? this.#layoutRect(el) : el.getBoundingClientRect());
			const id = this.#idOf(el);
			order.push(id);
			byEl.set(el, { id, rect });
			if (id) byId.set(id, rect);
		}
		return { byEl, byId, order };
	}

	#pageRect(r: DOMRectReadOnly): DOMRectReadOnly {
		return new DOMRectReadOnly(r.left + window.scrollX, r.top + window.scrollY, r.width, r.height);
	}

	#onManagedAttrChanged = (records: MutationRecord[]) => {
		if (!this.#ready) return;
		// Without an `id`, a morph turns the items into each other instead of moving them.
		if (records.some((r) => r.target.parentNode === this && ID_ATTRS.includes(r.attributeName ?? ""))) {
			this.#onChildrenMutated();
			return;
		}
		this.#syncItems();
		this.#restoreFocusIfLost();
	};

	#onChildrenMutated = (records?: MutationRecord[]) => {
		if (!this.#ready) return;
		// A grouped drag reconciles against the host that has the item, which
		// makes the receiving list's morph-tolerance apply.
		const ptr = this.#pointerHere;
		const drag: PointerDrag | KeyboardDrag | null = ptr?.active ? ptr : this.#keyboardHere;
		// A new text changes nothing outside a drag.
		if (!drag && records?.every((r) => r.type === "characterData")) return;

		const first = this.#pendingPatchLayout;
		this.#pendingPatchLayout = null;

		this.#syncItems();
		this.#restoreFocusIfLost();
		const items = this.#items();

		// On a mid-drag morph, a change within morph-tolerance keeps the drag
		// alive by re-linking refs; anything beyond it aborts.
		// Drag-internal mutations land here too and slip through as no-ops.
		if (drag) {
			this.#reconcileDragAgainstMutation(drag, items);
			return;
		}

		// Before measuring, which makes the glide end at the held order and
		// not at the one the patch asked for.
		const settled = this.#reassertHeld() ? this.#items() : items;

		if (!first) return;
		const changedIds = this.#externalChangedIds(first.order, settled);
		if (changedIds === null || changedIds.size === 0) {
			return;
		}
		this.#animateFromSnapshot(first, settled, changedIds);
	};

	// Put every held item back at the index it was dropped at. Returns
	// whether anything moved. Runs over the whole group, because a patch that
	// has not caught up puts the item back in the list it came from.
	//
	// Never releases a hold on markup that agrees: the drop's own DOM change
	// agrees with itself and arrives here before the first patch.
	//
	// Works out the whole order first and touches the list only when it differs.
	// A move lands here again, and a hold that can't have its index, as in a
	// list the patch made shorter, would otherwise move its item forever.
	#reassertHeld(): boolean {
		let moved = false;
		const members = this.#groupMembers();
		for (const host of members) {
			const held = new Map<HTMLElement, number>();
			for (const [id, { index }] of [...host.#held].sort(([, a], [, b]) => a.index - b.index)) {
				const item = this.#findInGroup(id);
				if (item && !this.#isDragged(id)) held.set(item, index);
			}
			const items = host.#items();
			const want = items.filter((el) => !held.has(el));
			for (const [item, index] of held) want.splice(index, 0, item);
			if (want.length === items.length && want.every((el, i) => el === items[i])) continue;
			for (let i = want.length - 1; i >= 0; i--) {
				if (held.has(want[i])) host.insertBefore(want[i], want[i + 1] ?? null);
			}
			moved = true;
		}
		if (moved) for (const host of members) host.#syncItems();
		return moved;
	}

	// Record a drop the server has not confirmed. Without an id nothing can
	// be matched against a later patch.
	#holdDrop(id: string, index: number, fromHost: NeoSortable, fromIndex: number): void {
		if (!id) return;
		for (const host of this.#groupHosts()) {
			// 2 lists holding the same item would pull it back and forth.
			host.#held.delete(id);
			// The drop shifted the other held items of the lists it changed.
			const order = host.order;
			for (const [other, held] of host.#held) {
				const at = order.indexOf(other);
				if (at >= 0) held.index = at;
			}
		}
		if (this.#commitMode === "server") this.#held.set(id, { index, fromHost, fromIndex });
	}

	// Whether the live list is within this host's morph-tolerance of the
	// last snapshot:
	//   - none: same id order, same per-id content, dragged item free to roam.
	//   - reorder: same id set, same per-id content, order ignored.
	//   - content: same id set.
	//   - all: the dragged item is still there.
	#semanticsUnchanged(drag: PointerDrag | KeyboardDrag, items: HTMLElement[], dragId: string): boolean {
		const liveDragEl = items.find((el) => this.#idOf(el) === dragId);
		if (!liveDragEl) return false;
		const tolerance = this.#morphTolerance;
		if (tolerance === "all") return true;

		if (items.length !== drag.hostContent.size) return false;
		if (tolerance === "reorder" || tolerance === "content") {
			const seen = new Set<string>();
			for (const el of items) {
				const id = this.#idOf(el);
				if (!id) return false;
				if (seen.has(id)) return false;
				seen.add(id);
				if (!drag.hostContent.has(id)) return false;
				if (tolerance === "reorder" && drag.hostContent.get(id) !== this.#contentOf(el)) return false;
			}
			// Set-equality holds because same length + every live id in
			// hostContent + no duplicates -> every hostContent id in live.
			return true;
		}
		// Compare ordered ids with the dragged slot dropped on
		// both sides (the user is moving it).
		const startNoDrag = drag.hostOrder.filter((id) => id !== dragId);
		const liveNoDrag = items.filter((el) => el !== liveDragEl).map((el) => this.#idOf(el));
		if (!arraysEqual(liveNoDrag, startNoDrag)) return false;
		for (const el of items) {
			const id = this.#idOf(el);
			if (drag.hostContent.get(id) !== this.#contentOf(el)) return false;
		}
		return true;
	}

	#reconcileDragAgainstMutation(drag: PointerDrag | KeyboardDrag, items: HTMLElement[]): void {
		// Not the id of drag.item, which a morph can turn into another item.
		const dragId = drag.startOrder[drag.startIndex];
		// No stable id -> can't distinguish node-recreate from content-swap.
		// Ignore; ids on every <neo-sortable-item> are the authoring contract.
		if (!dragId) return;
		if (!this.#semanticsUnchanged(drag, items, dragId)) {
			this.#abortDragForExternalChange(drag);
			return;
		}
		// On a no-op morph, re-link the dragged ref by id so future
		// pointer/key events act on the live node.
		const liveDragEl = items.find((el) => this.#idOf(el) === dragId)!;
		if (liveDragEl !== drag.item) drag.item.removeAttribute("aria-grabbed");
		drag.item = liveDragEl;
		// Re-stamp the role stripped by morph when the component owns it.
		// The drag states are custom states, out of a morph's reach.
		if (this.#ownsRole) setAttrIfChanged(this, "role", "list");
		const ptr = isPointerDrag(drag) ? drag : null;
		// The server order has the item at its old place. A placeholder holds the new one
		// in a pointer drag without a proxy.
		if (!ptr || ptr.proxy) {
			// morph-tolerance="all" lets a morph shorten the list. Placing the
			// item past the end would mutate the list, and so land here, forever.
			drag.lastIndex = Math.min(drag.lastIndex, items.length - 1);
			if (items.indexOf(drag.item) !== drag.lastIndex) this.#placeItemAt(drag.item, drag.lastIndex);
		}
		if (!ptr) {
			setAttrIfChanged(drag.item, "aria-grabbed", "true");
			// Morph stripped tabindex (or replaced the grip span) and the
			// browser blurred synchronously. #onFocusOut deferred its drop;
			// this refocus runs first.
			this.#gripOf(drag.item).focus?.();
		}
		if (ptr) {
			// A node the morph put in d.item's place has no float animation.
			if (!ptr.proxy) this.#placeFloat(ptr);
			// A morph of <body> removed the copy or made it an element of the page.
			else if (!ptr.proxy.isConnected || !ptr.proxy.hasAttribute("data-neo-sortable-ignore")) this.#insertProxy(ptr);
			// The placeholder is light-DOM with no id in the morph source.
			// Morph either strips it or position-pairs it into a real item.
			// In the second case d.placeholder is still connected but masquerading;
			// trust the marker, not identity, and rebuild if gone.
			const phStale = !ptr.placeholder.isConnected || !ptr.placeholder.hasAttribute("data-neo-sortable-placeholder");
			if (phStale) {
				ptr.placeholder = this.#rebuildPlaceholder(ptr);
			}
			// Re-attach at the current drop slot (d.lastIndex), not the
			// drag-start anchor; proxy mode parents the placeholder to d.item.
			if (ptr.proxy) {
				if (!ptr.placeholder.isConnected) ptr.item.appendChild(ptr.placeholder);
			} else if (!ptr.placeholder.isConnected) {
				const siblings = this.#items().filter((el) => el !== ptr.item);
				const ref = siblings[ptr.lastIndex] ?? null;
				this.insertBefore(ptr.placeholder, ref);
			}
		}
		// After the placeholder settled, which shifts the held item's position.
		this.#syncDragSheet();
		// A tolerated morph changes what the next one is judged against.
		drag.hostOrder = this.order;
		drag.hostContent = this.#snapshotContent(this.#items());
	}

	// Fresh placeholder mirroring #promote's inline styles.
	// Used when morph repurposed the original into a real item.
	#rebuildPlaceholder(d: PointerDrag): HTMLElement {
		const ph = document.createElement("div");
		ph.setAttribute("data-neo-sortable-placeholder", "");
		ph.setAttribute("data-neo-sortable-ignore", "");
		ph.setAttribute("aria-hidden", "true");
		ph.style.boxSizing = "border-box";
		const tpl = this.querySelector<HTMLTemplateElement>(":scope > template[data-neo-sortable-placeholder]");
		if (tpl) {
			ph.appendChild(tpl.content.cloneNode(true));
			ph.setAttribute("data-neo-sortable-custom-placeholder", "");
		}
		if (d.proxy) {
			ph.style.position = "absolute";
			ph.style.inset = "0";
			ph.style.margin = "0";
			ph.style.pointerEvents = "none";
			ph.style.visibility = "visible";
		} else {
			ph.style.width = `${d.w}px`;
			ph.style.height = `${d.h}px`;
			ph.style.flex = "0 0 auto";
		}
		return ph;
	}

	// Tear down the drag because slot data changed under it. Don't restore
	// because the morph owns the new state. Emit neo-sortable-end with aborted:
	// true so hosts can distinguish from cancel / clean drop.
	#abortDragForExternalChange(drag: PointerDrag | KeyboardDrag): void {
		// The gesture state is on the host that received it, the DOM to clean
		// up in the host that has the item.
		const owner = dragOwner ?? this;
		// Not the id of drag.item, which a morph can turn into another item.
		const id = drag.startOrder[drag.startIndex];
		const item = this.#items().find((el) => this.#idOf(el) === id) ?? null;
		const detail = {
			id,
			from: drag.startIndex,
			to: -1,
			changed: false,
			aborted: true,
			fromList: owner.id,
			toList: this.id,
		};
		if (isPointerDrag(drag)) {
			// Latch before clearing #pointer. The document listeners stay attached
			// but switch to absorb-only until pointerup. This stops the browser from
			// growing a native text-selection drag from the original mousedown anchor.
			owner.#abortedPointerId = drag.pointerId;
			owner.#pointer = null;
			owner.#releaseDrag();
			owner.#clearFlip();
			this.#clearFlip();
			owner.#endFloat();
			owner.#removeProxy(drag);
			// Morph can position-pair our unkey'd placeholder into a real item,
			// and drag.placeholder by identity may then be a live entry.
			// Only strip nodes that still carry the marker.
			if (drag.placeholder.isConnected && drag.placeholder.hasAttribute("data-neo-sortable-placeholder")) {
				drag.placeholder.remove();
			}
			// Sweep stray placeholder-marked nodes
			// (re-emitted by morph, nested-sortable leakage), but not the author's <template>.
			for (const stray of this.querySelectorAll<HTMLElement>(
				":scope > [data-neo-sortable-placeholder]:not(template)",
			)) {
				stray.remove();
			}
			owner.#endDragState(this);
			// Drop any text selection the browser grew between mousedown
			// and now (pre-threshold move, or a selection inside the item).
			const sel = document.getSelection();
			sel?.removeAllRanges?.();
			owner.#emit("neo-sortable-end", item, detail);
		} else {
			owner.#keyboard = null;
			owner.#releaseDrag();
			owner.#clearFlip();
			this.#clearFlip();
			if (drag.item.isConnected) drag.item.removeAttribute("aria-grabbed");
			owner.#endDragState(this);
			owner.#unlockScrollAnchor();
			this.#announce("Reordering cancelled. List updated by another source.");
			owner.#emit("neo-sortable-end", item, detail);
		}
	}

	#externalChangedIds(before: readonly string[], afterItems: readonly HTMLElement[]): Set<string> | null {
		const after = afterItems.map((el) => this.#idOf(el));
		if (before.length !== after.length) return null;
		if (before.some((id) => !id) || after.some((id) => !id)) return null;

		const counts = new Map<string, number>();
		for (const id of before) counts.set(id, (counts.get(id) ?? 0) + 1);
		for (const id of after) {
			const n = counts.get(id);
			if (!n) return null;
			if (n === 1) counts.delete(id);
			else counts.set(id, n - 1);
		}
		if (counts.size > 0) return null;

		const changed = new Set<string>();
		for (let i = 0; i < after.length; i++) {
			if (before[i] !== after[i]) changed.add(after[i]);
		}
		return changed;
	}

	// A glide's CSS transition as Web Animations timing, or null for none.
	#glideTiming(kind: "move" | "dock"): { duration: number; easing: string } | null {
		if (reducedMotion()) return null;
		const cs = getComputedStyle(this.#probes[kind]);
		const raw = cs.transitionDuration.trim();
		const duration = raw.endsWith("ms") ? Number.parseFloat(raw) : Number.parseFloat(raw) * 1000;
		if (!(duration > 0)) return null;
		return { duration, easing: cs.transitionTimingFunction.trim() || "ease" };
	}

	// Hit-test settled layout, not in-flight FLIP boxes.
	#layoutRect(el: HTMLElement): DOMRectReadOnly {
		const r = el.getBoundingClientRect();
		if (!this.#flips.has(el)) return r;

		const transform = getComputedStyle(el).transform;
		if (!transform || transform === "none") return r;

		let tx = 0;
		let ty = 0;
		const matrix = transform.match(/^matrix\((.+)\)$/);
		if (matrix) {
			const parts = matrix[1].split(",").map((v) => Number.parseFloat(v));
			tx = parts[4] || 0;
			ty = parts[5] || 0;
		} else {
			const matrix3d = transform.match(/^matrix3d\((.+)\)$/);
			if (matrix3d) {
				const parts = matrix3d[1].split(",").map((v) => Number.parseFloat(v));
				tx = parts[12] || 0;
				ty = parts[13] || 0;
			}
		}
		if (tx === 0 && ty === 0) return r;
		return new DOMRectReadOnly(r.left - tx, r.top - ty, r.width, r.height);
	}

	#targetIndexIn(list: HTMLElement[], px: number, py: number): number {
		const o = this.#orientation;
		if (o === "vertical") {
			let i = 0;
			for (; i < list.length; i++) {
				const r = this.#layoutRect(list[i]);
				if (py < r.top + r.height / 2) break;
			}
			return i;
		}
		if (o === "horizontal") {
			// Right to left, items run leftward in DOM order.
			const rtl = isRTL(this);
			let i = 0;
			for (; i < list.length; i++) {
				const r = this.#layoutRect(list[i]);
				const mid = r.left + r.width / 2;
				if (rtl ? px > mid : px < mid) break;
			}
			return i;
		}
		return this.#gridTargetIndex(px, py, list.length + 1);
	}

	#gridTargetIndex(px: number, py: number, slots: number): number {
		if (slots <= 1) return 0;
		const rows = this.#gridRows();
		if (rows.length === 0) return 0;
		if (py < rows[0].top) return 0;
		if (py > rows[rows.length - 1].bottom) return slots - 1;

		const cols = this.#gridColumnCount();
		const col = this.#gridColumnIndex(px, cols);
		const row = this.#gridRowIndex(py, rows);
		return Math.max(0, Math.min(slots - 1, row * cols + col));
	}

	#gridColumnCount(): number {
		const cols = getComputedStyle(this)
			.gridTemplateColumns.trim()
			.split(/\s+/)
			.filter((v) => v !== "" && v !== "none").length;
		return Math.max(1, cols || this.#columns(this.#items()));
	}

	#gridColumnIndex(rawPx: number, cols: number): number {
		if (cols <= 1) return 0;
		const host = this.getBoundingClientRect();
		// Right to left, column 0 is at the right edge. Mirror the pointer
		// so the left-to-right walk over the tracks still applies.
		const px = isRTL(this) ? host.left + host.right - rawPx : rawPx;
		const style = getComputedStyle(this);
		const gap = this.#cssPx(style.columnGap);
		const tracks = style.gridTemplateColumns
			.trim()
			.split(/\s+/)
			.map((v) => Number.parseFloat(v))
			.filter((n) => Number.isFinite(n) && n > 0);

		if (tracks.length === cols) {
			let left = host.left;
			for (let i = 0; i < tracks.length; i++) {
				const right = left + tracks[i];
				if (px < right + gap / 2) return i;
				left = right + gap;
			}
			return cols - 1;
		}

		const x = px - host.left;
		const col = Math.floor((x / Math.max(1, host.width)) * cols);
		return Math.max(0, Math.min(cols - 1, col));
	}

	#gridRowIndex(py: number, rows: readonly { top: number; bottom: number }[]): number {
		let target = 0;
		let bestD = Infinity;
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			const dy = py < row.top ? row.top - py : py > row.bottom ? py - row.bottom : 0;
			if (dy < bestD) {
				bestD = dy;
				target = i;
			}
		}
		return target;
	}

	#gridRows(): { top: number; bottom: number }[] {
		const rows: { top: number; bottom: number }[] = [];
		for (const el of this.#gridFlowEls()) {
			const r = this.#layoutRect(el);
			const row = rows[rows.length - 1];
			const tol = Math.max(1, r.height / 2);
			if (!row || Math.abs(r.top - row.top) > tol) {
				rows.push({ top: r.top, bottom: r.bottom });
			} else {
				row.top = Math.min(row.top, r.top);
				row.bottom = Math.max(row.bottom, r.bottom);
			}
		}
		return rows;
	}

	#gridFlowEls(): HTMLElement[] {
		const d = this.#pointerHere;
		const out: HTMLElement[] = [];
		for (const el of Array.from(this.children)) {
			if (!(el instanceof HTMLElement)) continue;
			if (!d?.proxy && el === d?.item) continue;
			if (el instanceof HTMLTemplateElement) continue;
			if (el.hasAttribute("data-neo-sortable-ignore") && el !== d?.placeholder) {
				continue;
			}
			out.push(el);
		}
		return out;
	}

	#cssPx(value: string): number {
		const n = Number.parseFloat(value);
		return Number.isFinite(n) ? n : 0;
	}

	// arriving names an item that comes in from another list, where no glide
	// can start.
	#flipReorder(mutate: () => void, arriving: HTMLElement | null = null) {
		const d = this.#pointerHere;
		const dragged = arriving ?? (d?.active ? d.item : null);
		const els = this.#items().filter((el) => el !== dragged && el !== d?.placeholder);
		const first = this.#snapshotOf(els);
		mutate();
		// Before any measurement, because the move shifted the held
		// item's position, which the lift rule selects by.
		this.#syncDragSheet();
		this.#animateFromSnapshot(first, els);
	}

	#animateFromSnapshot(first: LayoutSnapshot, els: HTMLElement[], onlyIds: ReadonlySet<string> | null = null) {
		const timing = this.#glideTiming("move");
		if (!timing) return;
		const moving = els.filter(
			(el) => (!onlyIds || onlyIds.has(this.#idOf(el))) && this.#snapshotRectFor(first, el) !== undefined,
		);
		// Clear in-flight FLIP before measuring final boxes.
		for (const el of moving) this.#flips.get(el)?.cancel();
		for (const el of moving) {
			const f = this.#snapshotRectFor(first, el)!;
			const l = this.#pageRect(el.getBoundingClientRect());
			this.#glide(el, f.left - l.left, f.top - l.top, timing);
		}
	}

	#glide(el: HTMLElement, dx: number, dy: number, timing: { duration: number; easing: string }) {
		if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
			this.#flips.delete(el);
			return;
		}
		// No end keyframe, which glides the item back to its own transform.
		const anim = el.animate([{ offset: 0, transform: `translate(${dx}px, ${dy}px)` }], timing);
		this.#flips.set(el, anim);
		const done = () => {
			if (this.#flips.get(el) === anim) this.#flips.delete(el);
		};
		anim.addEventListener("finish", done);
		anim.addEventListener("cancel", done);
	}

	// Glide 1 item to its slot from a viewport rect. A dragged item followed
	// the pointer, which leaves no earlier slot to snapshot.
	#dock(item: HTMLElement, from: DOMRectReadOnly): void {
		const timing = this.#glideTiming("dock");
		if (!timing || !item.isConnected) return;
		this.#flips.get(item)?.cancel();
		const to = item.getBoundingClientRect();
		this.#glide(item, from.left - to.left, from.top - to.top, timing);
	}

	// Move an item nobody is dragging to a slot, and glide it and the rows
	// of the lists it leaves and joins.
	#relocate(toHost: NeoSortable, item: HTMLElement, index: number): void {
		const fromHost = item.parentElement instanceof NeoSortable ? item.parentElement : null;
		const itemFrom = item.getBoundingClientRect();
		if (fromHost) fromHost.#flips.get(item)?.cancel();
		const crossed = fromHost !== toHost ? fromHost : null;
		const fromFirst = crossed ? crossed.#snapshotOf(crossed.#items().filter((el) => el !== item)) : null;
		toHost.#flipReorder(() => {
			const rest = toHost.#items().filter((el) => el !== item);
			toHost.insertBefore(item, rest[index] ?? null);
		}, item);
		if (crossed && fromFirst) crossed.#animateFromSnapshot(fromFirst, crossed.#items());
		toHost.#dock(item, itemFrom);
	}

	#snapshotRectFor(snapshot: LayoutSnapshot, el: HTMLElement): DOMRectReadOnly | undefined {
		const id = this.#idOf(el);
		const byEl = snapshot.byEl.get(el);
		if (byEl && byEl.id === id) return byEl.rect;
		return id ? snapshot.byId.get(id) : byEl?.rect;
	}

	#clearFlip() {
		const flips = [...this.#flips.values()];
		this.#flips.clear();
		for (const anim of flips) anim.cancel();
	}

	// Group member under the point, innermost first, which lets a nested
	// sortable win over its container. A point off every member keeps the
	// current host, or the item would jump home between 2 lists.
	#groupHostAt(d: PointerDrag, clientX: number, clientY: number, members: NeoSortable[]): NeoSortable {
		let best: NeoSortable | null = null;
		let bestArea = Number.POSITIVE_INFINITY;
		for (const member of members) {
			const r = member.getBoundingClientRect();
			if (clientX < r.left || clientX > r.right) continue;
			if (clientY < r.top || clientY > r.bottom) continue;
			const area = r.width * r.height;
			if (area < bestArea) {
				best = member;
				bestArea = area;
			}
		}
		return best ?? d.host;
	}

	// Viewport box the floating element is clamped to, the union of the
	// members. Null when unclamped.
	#dragBounds(members: NeoSortable[]): { left: number; top: number; right: number; bottom: number } | null {
		if (this.#isUnclamped) return null;
		const rects = members.map((member) => member.getBoundingClientRect());
		return {
			left: Math.min(...rects.map((r) => r.left)),
			top: Math.min(...rects.map((r) => r.top)),
			right: Math.max(...rects.map((r) => r.right)),
			bottom: Math.max(...rects.map((r) => r.bottom)),
		};
	}

	// Hand the item to another group member, and glide the rows of both lists.
	#migrate(d: PointerDrag | KeyboardDrag, target: NeoSortable, ref: HTMLElement | null): void {
		const from = d.host;
		const fromEls = from.#items().filter((el) => el !== d.item);
		const fromFirst = from.#snapshotOf(fromEls);
		target.#flipReorder(() => {
			target.insertBefore(d.item, ref);
			d.host = target;
		}, d.item);
		from.#syncDragSheet();
		from.#animateFromSnapshot(fromFirst, fromEls);
		// The gesture owner keeps its drag state for the whole gesture, which
		// keeps text selection off in the list the item came from.
		if (from !== this) from.#setDragState(null);
		target.#setDragState(isPointerDrag(d) ? "pointer" : "keyboard");
		from.#syncItems();
		target.#syncItems();
		d.hostOrder = target.order;
		d.hostContent = target.#snapshotContent(target.#items());
	}

	#placeItemAt(item: HTMLElement, index: number): boolean {
		const others = this.#items().filter((el) => el !== item);
		const ref = others[index] ?? null;
		if (ref === item) return false;
		const before = this.#items().indexOf(item);
		this.insertBefore(item, ref);
		return this.#items().indexOf(item) !== before;
	}

	// Finds the items by id, because a morph can turn one into another,
	// and leaves out those it moved elsewhere. The dragged item can be in a peer.
	#restore({ host, startIndex, startOrder, startOrderEls }: PointerDrag | KeyboardDrag) {
		const home = this.#items();
		const away = host === this ? [] : host.#items();
		for (const [i, id] of startOrder.entries()) {
			const items = i === startIndex ? [...home, ...away] : home;
			const el = id ? items.find((item) => this.#idOf(item) === id) : startOrderEls[i];
			if (el?.parentNode === this || (el && i === startIndex && el.parentNode === host)) this.appendChild(el);
		}
		if (host === this) return;
		host.#syncItems();
		this.#syncItems();
	}

	// Dispatches on the item, which lets a listener on it hear only its own
	// drags. Without an item on the page the host dispatches, because nothing
	// hears an event on a detached node.
	#emit(
		type: "neo-sortable-start" | "neo-sortable-move" | "neo-sortable-end",
		item: HTMLElement | null,
		detail: Record<string, unknown>,
	) {
		const target = item?.isConnected ? item : this;
		target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
	}

	#dragStart(item: HTMLElement): DragStart {
		const items = this.#items();
		const startIndex = items.indexOf(item);
		const startOrder = items.map((el) => this.#idOf(el));
		return {
			item,
			host: this,
			startIndex,
			lastIndex: startIndex,
			startOrderEls: items,
			startOrder,
			hostOrder: startOrder,
			hostContent: this.#snapshotContent(items),
		};
	}

	#onPointerDown = (e: PointerEvent) => {
		if (this.#isDisabled || dragOwner) return;
		if (e.pointerType === "mouse" && e.button !== 0) return;
		const target = e.target as Element | null;
		if (!target) return;

		const item = this.#items().find((it) => it.contains(target)) ?? null;
		if (!item) return;
		const handle = item.querySelector<HTMLElement>("[data-neo-sortable-handle]");
		if (handle) {
			if (!handle.contains(target)) return;
		} else {
			const hit = target.closest(INTERACTIVE);
			if (hit && item.contains(hit)) return;
		}

		const r = item.getBoundingClientRect();
		dragOwner = this;
		this.#pointer = {
			...this.#dragStart(item),
			pointerId: e.pointerId,
			placeholder: document.createElement("div"),
			proxy: null,
			pressX: e.clientX,
			pressY: e.clientY,
			grabX: e.clientX - r.left,
			grabY: e.clientY - r.top,
			homeLeft: 0,
			homeTop: 0,
			w: 0,
			h: 0,
			lastLeft: 0,
			lastTop: 0,
			lastClientX: e.clientX,
			lastClientY: e.clientY,
			scrollers: [],
			active: false,
		};
		document.addEventListener("pointermove", this.#onPointerMove);
		document.addEventListener("pointerup", this.#onPointerUp);
		document.addEventListener("pointercancel", this.#onPointerCancel);
	};

	// The pressed item after the morphs since the press, which can turn
	// its element into another item, replace it or remove it.
	#pressedItem(d: PointerDrag): HTMLElement | undefined {
		const id = d.startOrder[d.startIndex];
		const items = this.#items().filter((el) => this.#idOf(el) === id);
		if (items.includes(d.item)) return d.item;
		return id ? items[0] : undefined;
	}

	// Avoid reflow between measuring and drag-layer setup.
	#promote(d: PointerDrag, item: HTMLElement, e: PointerEvent) {
		Object.assign(d, this.#dragStart(item));
		d.active = true;
		// Drop the stray selection the pre-threshold mousedown grew on a
		// whole-item grip; user-select:none only stops it from here on.
		document.getSelection()?.removeAllRanges?.();
		const r = d.item.getBoundingClientRect();
		// From the press, because a morph can move the item away from the pointer.
		d.grabX += e.clientX - d.pressX;
		d.grabY += e.clientY - d.pressY;
		d.homeLeft = r.left;
		d.homeTop = r.top;
		d.lastLeft = r.left;
		d.lastTop = r.top;
		d.w = r.width;
		d.h = r.height;

		const ph = d.placeholder;
		ph.setAttribute("data-neo-sortable-placeholder", "");
		ph.setAttribute("data-neo-sortable-ignore", "");
		ph.setAttribute("aria-hidden", "true");
		ph.style.boxSizing = "border-box";
		ph.replaceChildren();
		const tpl = this.querySelector<HTMLTemplateElement>(":scope > template[data-neo-sortable-placeholder]");
		if (tpl) {
			ph.appendChild(tpl.content.cloneNode(true));
			ph.setAttribute("data-neo-sortable-custom-placeholder", "");
		}

		// A grid has no single axis to float the item along. In a group an
		// ancestor of either list could clip the item on its way.
		if (this.#orientation === "grid" || this.#groupName !== "") {
			this.#insertProxy(d);
			ph.style.position = "absolute";
			ph.style.inset = "0";
			ph.style.margin = "0";
			ph.style.pointerEvents = "none";
			ph.style.visibility = "visible";
			d.item.appendChild(ph);
		} else {
			ph.style.width = `${r.width}px`;
			ph.style.height = `${r.height}px`;
			ph.style.flex = "0 0 auto";
			ph.style.margin = getComputedStyle(d.item).margin;
			this.insertBefore(ph, d.item);
		}

		this.#setDragState("pointer");
		// The item floats (or hides, in proxy mode) through the drag sheet.
		this.#syncDragSheet();
		if (!d.proxy) this.#placeFloat(d);
		this.setPointerCapture?.(e.pointerId);
		this.#lockScrollAnchor();
		// Of every member, which lets edge auto-scroll pan the receiving list.
		d.scrollers = [...new Set(this.#groupMembers().flatMap((m) => m.#scrollers()))];
		this.#autoScrollRaf ??= requestAnimationFrame(this.#autoScrollTick);
		this.#emit("neo-sortable-start", d.item, {
			id: this.#idOf(d.item),
			index: d.startIndex,
			list: this.id,
		});
	}

	// Adds the copy of the item that follows the pointer.
	#insertProxy(d: PointerDrag) {
		const proxy = d.item.cloneNode(true) as HTMLElement;
		// biome-ignore lint/plugin/no-id-write: generated clone
		proxy.removeAttribute("id");
		for (const el of proxy.querySelectorAll<HTMLElement>("[id]")) {
			// biome-ignore lint/plugin/no-id-write: generated clone
			el.removeAttribute("id");
		}
		proxy.setAttribute("aria-hidden", "true");
		proxy.setAttribute("inert", "");
		proxy.setAttribute("data-neo-sortable-ignore", "");
		proxy.style.position = "fixed";
		proxy.style.margin = "0";
		proxy.style.boxSizing = "border-box";
		proxy.style.width = `${d.w}px`;
		proxy.style.height = `${d.h}px`;
		proxy.style.left = `${d.lastLeft}px`;
		proxy.style.top = `${d.lastTop}px`;
		proxy.style.zIndex = "9999";
		proxy.style.pointerEvents = "none";
		proxy.style.transition = "none";
		document.body.appendChild(proxy);
		d.proxy = proxy;
	}

	// Later, because a morph that removes the sortable may have picked the copy
	// as its next node, and a detached node ends its loop. A morph can also
	// turn the copy into an element of the page, which has to stay.
	#removeProxy({ proxy }: PointerDrag) {
		queueMicrotask(() => {
			if (proxy?.hasAttribute("data-neo-sortable-ignore")) proxy.remove();
		});
	}

	#onPointerMove = (e: PointerEvent) => {
		// Drag was externally aborted but the button is still down. Eat
		// the move so the browser can't grow a text-selection drag.
		if (this.#abortedPointerId !== null && e.pointerId === this.#abortedPointerId) {
			e.preventDefault();
			return;
		}
		const d = this.#pointer;
		if (!d || e.pointerId !== d.pointerId) return;
		if (!d.active) {
			if (Math.hypot(e.clientX - d.pressX, e.clientY - d.pressY) < DRAG_THRESHOLD) {
				return;
			}
			const item = this.#pressedItem(d);
			if (!item) {
				this.#cancelPointer();
				return;
			}
			this.#promote(d, item, e);
		}
		e.preventDefault();
		d.lastClientX = e.clientX;
		d.lastClientY = e.clientY;
		this.#dragMoveTo(d, e.clientX, e.clientY);
	};

	// Position the floating element at (clientX, clientY) and reorder to
	// the slot under it. Shared by the pointer move and the auto-scroll
	// tick, which calls it with the last pointer position after a scroll.
	#dragMoveTo(d: PointerDrag, clientX: number, clientY: number) {
		// Without a proxy the item floats in its own list and can't leave it.
		const members = d.proxy ? this.#groupMembers() : [this];
		const target = this.#groupHostAt(d, clientX, clientY, members);
		const o = target.#orientation;
		// Natural (unclamped) position the floating element would take.
		// A grouped drag locks no axis, or lists beside this one are out of reach.
		const grouped = this.#groupName !== "";
		const rawLeft = !grouped && o === "vertical" ? d.homeLeft : clientX - d.grabX;
		const rawTop = !grouped && o === "horizontal" ? d.homeTop : clientY - d.grabY;
		let left = rawLeft;
		let top = rawTop;
		// Clamp only the visual position (fixed = viewport coords);
		// the hit-test stays on unclamped coords so clamping can't block the
		// last slot. The lower bound takes precedence for over-sized items.
		const bounds = this.#dragBounds(members);
		if (bounds) {
			left = Math.min(Math.max(left, bounds.left), Math.max(bounds.left, bounds.right - d.w));
			top = Math.min(Math.max(top, bounds.top), Math.max(bounds.top, bounds.bottom - d.h));
		}
		d.lastLeft = left;
		d.lastTop = top;
		if (d.proxy) {
			d.proxy.style.left = `${left}px`;
			d.proxy.style.top = `${top}px`;
		} else {
			this.#placeFloat(d);
		}

		const siblings = target.#items().filter((el) => el !== d.item && el !== d.placeholder);
		let targetX = clientX;
		let targetY = clientY;
		if (o === "grid") {
			// Tile center from the unclamped position;
			// `bounded` must not shrink the reachable target area.
			targetX = rawLeft + d.w / 2;
			targetY = rawTop + d.h / 2;
		}
		const idx = target.#targetIndexIn(siblings, targetX, targetY);
		const from = d.host;
		if (target === from && target.#logicalIndex(d.item) === idx) return;
		const ref = siblings[idx] ?? null;

		if (target !== from) {
			this.#migrate(d, target, ref);
		} else {
			target.#flipReorder(() => {
				target.insertBefore(d.proxy ? d.item : d.placeholder, ref);
			});
		}
		const to = target.#logicalIndex(d.item);
		this.#emit("neo-sortable-move", d.item, {
			id: this.#idOf(d.item),
			from: d.lastIndex,
			to,
			fromList: from.id,
			toList: target.id,
		});
		d.lastIndex = to;
	}

	// The host and its flat-tree ancestors that scroll (nearest first), excluding
	// the document root. Edge auto-scroll pans these so a lifted item can
	// reach slots scrolled out of view. The flat tree reaches a scroll
	// container in an ancestor's shadow root, such as the viewport of
	// <neo-scroller>. The page itself is left alone; the drag holds
	// overflow-anchor:none and must not move it.
	#scrollers(): HTMLElement[] {
		const out: HTMLElement[] = [];
		let el: Element | null = this;
		while (el && el !== document.body && el !== document.documentElement) {
			const s = getComputedStyle(el);
			const y = (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight > el.clientHeight;
			const x = (s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth > el.clientWidth;
			if ((y || x) && el instanceof HTMLElement) out.push(el);
			el = flatParent(el);
		}
		return out;
	}

	// Keep a keyboard-moved item visible by panning its scrollable ancestors.
	// Uses the settled layout rect (#layoutRect) so an in-flight FLIP transform
	// can't aim the scroll at the vacated slot.
	#scrollItemIntoView(item: HTMLElement) {
		const MARGIN = 8;
		const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
		const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
		for (const sc of this.#scrollers()) {
			if (!sc.isConnected) continue;
			const ir = this.#layoutRect(item);
			const sr = sc.getBoundingClientRect();
			let dy = 0;
			let dx = 0;
			if (sc.scrollHeight > sc.clientHeight) {
				if (ir.top < sr.top + MARGIN) dy = ir.top - (sr.top + MARGIN);
				else if (ir.bottom > sr.bottom - MARGIN) dy = ir.bottom - (sr.bottom - MARGIN);
			}
			if (sc.scrollWidth > sc.clientWidth) {
				if (ir.left < sr.left + MARGIN) dx = ir.left - (sr.left + MARGIN);
				else if (ir.right > sr.right - MARGIN) dx = ir.right - (sr.right - MARGIN);
			}
			// A held arrow key retargets instead of stacking because scrollBy
			// recomputes from the live (possibly mid-animation) position.
			if (dx || dy) sc.scrollBy({ top: dy, left: dx, behavior });
		}
	}

	// Pan a scrollable ancestor while the lifted item rests in its edge band,
	// then re-run the hit-test so the placeholder chases the newly revealed slots.
	// Runs for the whole pointer drag; a frame with no edge contact is a cheap no-op.
	#autoScrollTick = () => {
		const d = this.#pointer;
		if (!d?.active) {
			this.#autoScrollRaf = null;
			return;
		}
		const EDGE = 48;
		const MAX = 16;
		// The item's edges and not the pointer, because where the item was
		// grabbed should not decide when the list scrolls.
		const box = (d.proxy ?? d.item).getBoundingClientRect();
		let scrolled = false;
		for (const sc of d.scrollers) {
			if (!sc.isConnected) continue;
			const r = sc.getBoundingClientRect();
			let dy = 0;
			if (sc.scrollHeight > sc.clientHeight) {
				// An item larger than the space between the bands is in both.
				// The deeper one wins.
				const above = r.top + EDGE - box.top;
				const below = box.bottom - (r.bottom - EDGE);
				if (above > below && above > 0 && sc.scrollTop > 0) {
					dy = -MAX * Math.min(1, above / EDGE);
				} else if (below > 0 && sc.scrollTop < sc.scrollHeight - sc.clientHeight) {
					dy = MAX * Math.min(1, below / EDGE);
				}
			}
			let dx = 0;
			if (sc.scrollWidth > sc.clientWidth) {
				// Right to left, scrollLeft runs from -max (left end) to 0.
				const span = sc.scrollWidth - sc.clientWidth;
				const minLeft = isRTL(sc) ? -span : 0;
				const before = r.left + EDGE - box.left;
				const after = box.right - (r.right - EDGE);
				if (before > after && before > 0 && sc.scrollLeft > minLeft) {
					dx = -MAX * Math.min(1, before / EDGE);
				} else if (after > 0 && sc.scrollLeft < minLeft + span) {
					dx = MAX * Math.min(1, after / EDGE);
				}
			}
			if (dx !== 0 || dy !== 0) {
				sc.scrollTop += dy;
				sc.scrollLeft += dx;
				scrolled = true;
			}
		}
		// Siblings moved under a stationary pointer; re-place to the slot.
		if (scrolled) this.#dragMoveTo(d, d.lastClientX, d.lastClientY);
		this.#autoScrollRaf = requestAnimationFrame(this.#autoScrollTick);
	};

	#stopAutoScroll() {
		if (this.#autoScrollRaf === null) return;
		cancelAnimationFrame(this.#autoScrollRaf);
		this.#autoScrollRaf = null;
	}

	#onPointerUp = (e: PointerEvent) => {
		if (this.#abortedPointerId !== null && e.pointerId === this.#abortedPointerId) {
			this.#releaseAbortedPointer();
			return;
		}
		const d = this.#pointer;
		if (!d || e.pointerId !== d.pointerId) return;
		this.#finishPointer(false);
	};

	#onPointerCancel = (e: PointerEvent) => {
		if (this.#abortedPointerId !== null && e.pointerId === this.#abortedPointerId) {
			this.#releaseAbortedPointer();
			return;
		}
		const d = this.#pointer;
		if (!d || e.pointerId !== d.pointerId) return;
		this.#finishPointer(true);
	};

	// Tear down absorb-mode after the button finally lifted.
	#releaseAbortedPointer(): void {
		this.#abortedPointerId = null;
		document.removeEventListener("pointermove", this.#onPointerMove);
		document.removeEventListener("pointerup", this.#onPointerUp);
		document.removeEventListener("pointercancel", this.#onPointerCancel);
		this.#stopAutoScroll();
		this.#unlockScrollAnchor();
	}

	#finishPointer(cancelled: boolean) {
		const d = this.#pointer;
		if (!d) return;
		document.removeEventListener("pointermove", this.#onPointerMove);
		document.removeEventListener("pointerup", this.#onPointerUp);
		document.removeEventListener("pointercancel", this.#onPointerCancel);
		this.#pointer = null;
		this.#releaseDrag();
		this.#stopAutoScroll();

		// A click, not a drag, never promoted and never locked the anchor.
		if (!d.active) return;
		this.#unlockScrollAnchor();

		// Before the teardown, which puts the item back into its slot.
		const releasedAt = (d.proxy ?? d.item).getBoundingClientRect();
		this.#clearFlip();
		d.host.#clearFlip();
		this.#endFloat();
		this.#endDragState(d.host);
		this.#removeProxy(d);
		if (d.proxy) d.placeholder.remove();

		if (cancelled) {
			if (!d.proxy) d.placeholder.remove();
			this.#restore(d);
		} else {
			if (!d.proxy) d.placeholder.replaceWith(d.item);
		}

		const host = cancelled ? this : d.host;
		host.#dock(d.item, releasedAt);
		const changed = !cancelled && (host !== this || !arraysEqual(d.startOrder, this.order));
		const id = this.#idOf(d.item);
		const to = host.#items().indexOf(d.item);
		// Before the event, whose handler can already commit or roll back.
		if (changed) host.#holdDrop(id, to, this, d.startIndex);
		this.#emit("neo-sortable-end", d.item, {
			id,
			from: d.startIndex,
			to,
			changed,
			fromList: this.id,
			toList: host.id,
		});
	}

	#cancelPointer() {
		if (this.#pointer) this.#finishPointer(true);
	}

	// First visual row width; fallback keeps Up/Down useful.
	#columns(items: HTMLElement[]): number {
		if (items.length === 0) return 1;
		const top = items[0].offsetTop;
		let n = 0;
		for (const it of items) {
			if (it.offsetTop !== top) break;
			n++;
		}
		return Math.max(1, n);
	}

	#onKeyDown = (e: KeyboardEvent) => {
		if (this.#isDisabled) return;
		const target = e.target as Element | null;
		if (!target) return;
		const item = this.#itemContaining(target);
		if (!item || !this.#items().includes(item)) return;
		const grip = this.#gripOf(item);
		if (!grip.contains(target)) return;
		// Without a handle the whole item is the grip, and a field in it needs
		// Enter, Space and the arrows for itself.
		if (grip === item) {
			const hit = target.closest(INTERACTIVE);
			if (hit && item.contains(hit)) return;
		}

		// A held item takes focus into the list it moves to, whose keydown then
		// drives the owner's gesture.
		const owner = dragOwner ?? this;
		const key = e.key;
		// Space/Enter picks the focused item up, or drops the held one.
		if (key === " " || key === "Enter") {
			e.preventDefault();
			if (e.repeat) return;
			if (owner.#keyboard) owner.#keyboardDrop();
			else if (!dragOwner) this.#keyboardPick(item);
			return;
		}
		if (key === "Escape") {
			if (!owner.#keyboard) return;
			e.preventDefault();
			owner.#keyboardCancel();
			return;
		}

		// Reorder keys move the held item only; pick it up with Space/Enter first.
		// Without a pickup, defer to the browser so the focused grip
		// scrolls/navigates normally. Tab/blur drops, Escape reverts.
		const k = owner.#keyboard;
		if (!k) return;
		const isHome = key === "Home";
		const isEnd = key === "End";
		const listStep = owner.#keyListStep(key);
		const step = owner.#keyStep(key);
		if (!isHome && !isEnd && listStep === 0 && step === 0) return;
		e.preventDefault();
		if (listStep !== 0) owner.#keyboardMoveToList(listStep);
		else if (isHome) owner.#keyboardMoveTo(0);
		else if (isEnd) owner.#keyboardMoveTo(k.host.#items().length - 1);
		else owner.#keyboardMove(step);
	};

	#keyStep(rawKey: string): number {
		const host = this.#keyboard?.host ?? this;
		const key = logicalArrow(host, rawKey);
		const o = host.#orientation;
		if (o === "vertical") {
			if (key === "ArrowUp") return -1;
			if (key === "ArrowDown") return 1;
			return 0;
		}
		if (o === "horizontal") {
			if (key === "ArrowLeft") return -1;
			if (key === "ArrowRight") return 1;
			return 0;
		}
		const cols = host.#gridColumnCount();
		if (key === "ArrowLeft") return -1;
		if (key === "ArrowRight") return 1;
		if (key === "ArrowUp") return -cols;
		if (key === "ArrowDown") return cols;
		return 0;
	}

	// Step to another list of the group, on the arrows the reorder axis leaves
	// free. A grid uses all 4.
	#keyListStep(rawKey: string): number {
		const k = this.#keyboard;
		if (!k || this.#groupName === "") return 0;
		const key = logicalArrow(k.host, rawKey);
		const o = k.host.#orientation;
		if (o === "vertical") {
			if (key === "ArrowLeft") return -1;
			if (key === "ArrowRight") return 1;
		} else if (o === "horizontal") {
			if (key === "ArrowUp") return -1;
			if (key === "ArrowDown") return 1;
		}
		return 0;
	}

	// Carry the held item to the adjacent group member, at the index it had.
	#keyboardMoveToList(step: number) {
		const k = this.#keyboard;
		if (!k) return;
		const from = k.host;
		const members = this.#groupMembers();
		const at = members.indexOf(from);
		const next = members[at + step];
		if (at < 0 || !next) return;
		const index = from.#items().indexOf(k.item);
		this.#migrate(k, next, next.#items()[index] ?? null);
		k.lastIndex = next.#items().indexOf(k.item);
		this.#emit("neo-sortable-move", k.item, {
			id: this.#idOf(k.item),
			from: index,
			to: k.lastIndex,
			fromList: from.id,
			toList: next.id,
		});
		this.#gripOf(k.item).focus?.({ preventScroll: true });
		next.#scrollItemIntoView(k.item);
		next.#announce(`${next.#listLabel}. Position ${k.lastIndex + 1} of ${next.#items().length}.`);
	}

	#keyboardPick(item: HTMLElement) {
		const start = this.#dragStart(item);
		dragOwner = this;
		this.#keyboard = start;
		this.#setDragState("keyboard");
		setAttrIfChanged(item, "aria-grabbed", "true");
		this.#syncDragSheet();
		this.#lockScrollAnchor();
		this.#emit("neo-sortable-start", item, {
			id: this.#idOf(item),
			index: start.startIndex,
			list: this.id,
		});
		const o = this.#orientation;
		const across = this.#groupName !== "" && o !== "grid";
		this.#announce(
			`Moving. Position ${start.startIndex + 1} of ${start.startOrder.length}. ` +
				`Arrow keys or home and end to move, ` +
				(across ? `${o === "vertical" ? "left and right" : "up and down"} to change list, ` : "") +
				`tab away to drop, escape to cancel.`,
		);
	}

	#keyboardMove(step: number) {
		const k = this.#keyboard;
		if (!k) return;
		const cur = k.host.#items().indexOf(k.item);
		this.#keyboardMoveTo(cur + step);
	}

	#keyboardMoveTo(index: number) {
		const k = this.#keyboard;
		if (!k) return;
		const host = k.host;
		const items = host.#items();
		const cur = items.indexOf(k.item);
		const next = Math.max(0, Math.min(items.length - 1, index));
		if (next === cur) return;
		let changed = false;
		host.#flipReorder(() => {
			changed = host.#placeItemAt(k.item, next);
		});
		if (!changed) return;
		const to = host.#items().indexOf(k.item);
		this.#emit("neo-sortable-move", k.item, {
			id: this.#idOf(k.item),
			from: k.lastIndex,
			to,
			fromList: host.id,
			toList: host.id,
		});
		k.lastIndex = to;
		// ATs may drop focus on reparenting. preventScroll because the
		// default focus scroll targets the in-flight FLIP box;
		// our own scroll uses the settled layout rect.
		this.#gripOf(k.item).focus?.({ preventScroll: true });
		host.#scrollItemIntoView(k.item);
		host.#announce(`Position ${to + 1} of ${items.length}.`);
	}

	#keyboardDrop() {
		const k = this.#keyboard;
		if (!k) return;
		const host = k.host;
		this.#keyboard = null;
		this.#releaseDrag();
		k.item.removeAttribute("aria-grabbed");
		this.#endDragState(host);
		this.#unlockScrollAnchor();
		const id = this.#idOf(k.item);
		const count = host.#items().length;
		const to = host.#items().indexOf(k.item);
		const changed = host !== this || !arraysEqual(k.startOrder, this.order);
		if (changed) host.#holdDrop(id, to, this, k.startIndex);
		this.#emit("neo-sortable-end", k.item, {
			id,
			from: k.startIndex,
			to,
			changed,
			fromList: this.id,
			toList: host.id,
		});
		const list = host === this ? "" : `in ${host.#listLabel} `;
		host.#announce(changed ? `Dropped ${list}at position ${to + 1} of ${count}.` : `Dropped. Order unchanged.`);
	}

	#keyboardCancel() {
		const k = this.#keyboard;
		if (!k) return;
		this.#keyboard = null;
		this.#releaseDrag();
		this.#clearFlip();
		k.host.#clearFlip();
		this.#restore(k);
		k.item.removeAttribute("aria-grabbed");
		this.#endDragState(k.host);
		this.#unlockScrollAnchor();
		this.#gripOf(k.item).focus?.();
		this.#emit("neo-sortable-end", k.item, {
			id: this.#idOf(k.item),
			from: k.startIndex,
			to: k.startIndex,
			changed: false,
			fromList: this.id,
			toList: this.id,
		});
		this.#announce("Reordering cancelled.");
	}

	// Track the grip's item id for #restoreFocusIfLost after a morph strips tabindex.
	#onFocusIn = (e: FocusEvent) => {
		const item = this.#itemContaining(e.target as Element | null);
		this.#focusedItemId = item ? this.#idOf(item) : "";
	};

	// 1. A non-null relatedTarget outside this sortable means real
	//    tab-out -> clear #focusedItemId so #restoreFocusIfLost won't fight the user.
	//    Null relatedTarget (morph strip, click on non-focusable)
	//    leaves it set for observer-path restoration.
	// 2. Keyboard-drag drop is microtask-deferred. A morph that strips
	//    tabindex triggers this focusout synchronously, but MO records
	//    drain first; reconcile refocuses, the deferred check sees
	//    focus inside, drop is suppressed. A real tab-out has focus
	//    already off the sortable by then and still drops.
	#onFocusOut = (e: FocusEvent) => {
		const next = e.relatedTarget as Node | null;
		if (next && this.contains(next)) return;
		if (next) {
			this.#focusedItemId = "";
		} else {
			// On a blur to nothing, either a morph stripped the grip
			// (the observer restore runs first, in the same microtask checkpoint,
			// and refocuses) or the user clicked empty space / pressed Escape.
			// If focus is still gone once that restore has had its turn,
			// it was the user. Drop the target so the next morph won't fight them.
			queueMicrotask(() => {
				if (this.contains(document.activeElement)) return;
				this.#focusedItemId = "";
			});
		}
		const owner = dragOwner;
		if (!owner || (owner !== this && !this.#keyboardHere)) return;
		queueMicrotask(() => {
			// The item takes focus along into the list it moves to.
			const k = owner.#keyboard;
			if (k && !k.host.contains(document.activeElement)) owner.#keyboardDrop();
		});
	};
}

if (!customElements.get("neo-sortable")) {
	customElements.define("neo-sortable", NeoSortable);
}
