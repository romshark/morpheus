import { attachHostStyle, type HostStyle } from "../host-style";
import { setState } from "../internal-state";
import { num } from "../num";
import { assignChildren, attachSlotRoot } from "../slot-root";

type Handle = "top" | "bottom" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

const ALL_HANDLES: readonly Handle[] = [
	"top",
	"bottom",
	"left",
	"right",
	"top-left",
	"top-right",
	"bottom-left",
	"bottom-right",
] as const;

const DEFAULT_ICON: Record<Handle, string> = {
	top: "grip-horizontal",
	bottom: "grip-horizontal",
	left: "grip-vertical",
	right: "grip-vertical",
	"top-left": "move-diagonal-2",
	"bottom-right": "move-diagonal-2",
	"top-right": "move-diagonal",
	"bottom-left": "move-diagonal",
};

const CURSOR_BY_HANDLE: Record<Handle, string> = {
	top: "ns-resize",
	bottom: "ns-resize",
	left: "ew-resize",
	right: "ew-resize",
	"top-left": "nwse-resize",
	"bottom-right": "nwse-resize",
	"top-right": "nesw-resize",
	"bottom-left": "nesw-resize",
};

// The drag cursor holds over the whole page, including content the pointer
// crosses. It comes from a document sheet, not an attribute on <html>,
// which a morph of the document strips. Counted, in case 2 drags overlap.
const cursorSheets = new Map<string, { sheet: CSSStyleSheet; users: number }>();

function holdCursor(cursor: string): void {
	let entry = cursorSheets.get(cursor);
	if (!entry) {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(`:root, :root * { cursor: ${cursor} !important; }`);
		entry = { sheet, users: 0 };
		cursorSheets.set(cursor, entry);
	}
	if (entry.users++ === 0) document.adoptedStyleSheets = [...document.adoptedStyleSheets, entry.sheet];
}

function releaseCursor(cursor: string): void {
	const entry = cursorSheets.get(cursor);
	if (!entry || entry.users === 0) return;
	entry.users--;
	if (entry.users === 0) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== entry.sheet);
}

interface ActiveDrag {
	handle: Handle;
	pointerId: number;
	startX: number;
	startY: number;
	startW: number;
	startH: number;
}

export class NeoResizable extends HTMLElement {
	#internals: ElementInternals;
	#slot: HTMLSlotElement;
	// The size from the attributes and the drag.
	#hostStyle: HostStyle;

	constructor() {
		super();
		this.#internals = this.attachInternals();
		this.#slot = attachSlotRoot(this);
		this.#hostStyle = attachHostStyle(this.shadowRoot!);
	}

	static readonly observedAttributes = [
		"handles",
		"min-width",
		"max-width",
		"min-height",
		"max-height",
		"width",
		"height",
	];

	#wired = new WeakSet<HTMLElement>();
	// Handles the component created, which give way to the page's own.
	#generated = new WeakSet<HTMLElement>();
	#childObserver: MutationObserver | null = null;
	#active: ActiveDrag | null = null;
	// Tracks the previous pointerdown for synthetic double-tap detection.
	// `dblclick` is mouse-only; without this, touch users never get the
	// kit's built-in handle reset.
	#lastTap: {
		time: number;
		handle: Handle | null;
		x: number;
		y: number;
	} = { time: 0, handle: null, x: 0, y: 0 };
	#ready = false;

	connectedCallback() {
		this.#ready = true;
		this.#syncHandles();
		// Re-reconcile handles when a morph strips/replaces the injected
		// handle spans while the host stays connected (no disconnect/ connect fires).
		// childList only (not subtree) so slotted-content morphs don't thrash this.
		this.#childObserver = new MutationObserver(() => this.#syncHandles());
		this.#childObserver.observe(this, { childList: true });
	}

	disconnectedCallback() {
		this.#ready = false;
		this.#endDrag();
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		// The handles stay, because they hold the page's own icons.
	}

	// Sizes apply here even while disconnected. Applying them on connect
	// would undo a drag or a reset each time the element moves in the page.
	attributeChangedCallback(name: string) {
		if (name !== "handles") this.#applyAttr(name);
		else if (this.#ready) this.#syncHandles();
	}

	// Mirror 1 size attribute, which is named like its CSS property.
	// Per attribute rather than a full sync, because a drag sets width and height
	// and a later `min-width` change mustn't clobber them.
	#applyAttr(name: string) {
		if (!/^(min-|max-)?(width|height)$/.test(name)) return;
		const v = this.getAttribute(name);
		this.#setSize(name, v);
		if (name === "width" || name === "height") this.#setSizeVar(name, v);
	}

	// A size the user set is important, which holds it against page CSS and the
	// server's `style`. One mirrored from an attribute is not, which lets page
	// CSS override it, as the doc site's footer does with `min-height`.
	#setSize(prop: string, value: string | null, important = false) {
		if (value === null || value === "") this.#hostStyle.removeProperty(prop);
		else this.#hostStyle.setProperty(prop, value, important ? "important" : "");
	}

	#setSizeVar(axis: "width" | "height", value: string | null, important = false) {
		this.#setSize(`--neo-resizable-${axis}`, value, important);
	}

	#parseHandles(): Set<Handle> {
		const raw = this.getAttribute("handles") ?? "";
		const out = new Set<Handle>();
		for (const tok of raw.split(/\s+/)) {
			if ((ALL_HANDLES as readonly string[]).includes(tok)) {
				out.add(tok as Handle);
			}
		}
		return out;
	}

	#syncHandles() {
		const desired = this.#parseHandles();

		// Reconcile against the live DOM, because a morph can strip or replace
		// handle spans while the host stays connected. Adopt the DOM's handles
		// (prerendered, morph-preserved or from before a move) so the inlined icon
		// survives, hide unlisted and drop duplicate ones, then create whatever's
		// still missing. wireHandle self-guards against double-binding, which makes
		// re-entrant observer calls converge.
		const handles = new Map<Handle, HTMLElement>();
		for (const el of this.querySelectorAll<HTMLElement>(":scope > [data-neo-resizable-handle]")) {
			const dir = el.getAttribute("data-neo-resizable-handle") as Handle | null;
			const valid = dir !== null && (ALL_HANDLES as readonly string[]).includes(dir);
			const prev = handles.get(dir as Handle);
			// The page's icon or handle can arrive after the host connects, from
			// the parser or a script, and then replaces the existing handle.
			if (!valid || this.#newIcon(dir as Handle) || (prev && !this.#generated.has(prev))) {
				el.remove();
				continue;
			}
			prev?.remove();
			handles.set(dir as Handle, el);
		}

		// Unlisted handles render nowhere, and stay in the DOM because they may
		// hold the page's own icon.
		const unlisted = new Set<HTMLElement>();
		for (const [dir, el] of handles) {
			if (desired.has(dir)) this.#wireHandle(el);
			else unlisted.add(el);
		}
		for (const dir of desired) {
			if (!handles.has(dir)) this.#createHandle(dir);
		}
		assignChildren(this, this.#slot, unlisted);
	}

	// The page's icon for dir that no handle holds yet.
	#newIcon(dir: Handle): HTMLElement | null {
		return this.querySelector<HTMLElement>(`:scope > [data-neo-resizable-icon="${dir}"]`);
	}

	#createHandle(dir: Handle): void {
		const wrap = document.createElement("span");
		wrap.setAttribute("data-neo-resizable-handle", dir);
		const userIcon = this.#newIcon(dir);
		if (userIcon) {
			wrap.appendChild(userIcon);
		} else {
			const icon = document.createElement("neo-icon");
			icon.setAttribute("name", DEFAULT_ICON[dir]);
			icon.setAttribute("aria-hidden", "true");
			wrap.appendChild(icon);
		}
		this.#generated.add(wrap);
		this.#wireHandle(wrap);
		this.appendChild(wrap);
	}

	// Wires a handle element at most once, even if syncHandles re-adopts it
	// across observer passes after a morph.
	#wireHandle(wrap: HTMLElement) {
		if (this.#wired.has(wrap)) return;
		this.#wired.add(wrap);
		wrap.addEventListener("pointerdown", this.#onHandlePointerDown);
		wrap.addEventListener("dblclick", this.#onHandleDblClick);
	}

	#handleFromEvent(e: Event): Handle | null {
		const el = e.currentTarget;
		if (!(el instanceof HTMLElement)) return null;
		// A morph can preserve a handle node while changing its direction.
		// Resolve the live attribute at gesture time instead of closing over it.
		const dir = el.getAttribute("data-neo-resizable-handle");
		if (!(ALL_HANDLES as readonly string[]).includes(dir ?? "")) return null;
		return dir as Handle;
	}

	#onHandleDblClick = (e: MouseEvent) => {
		const dir = this.#handleFromEvent(e);
		if (!dir) return;
		if (this.#active) return;
		e.preventDefault();
		e.stopPropagation();
		const isCorner = dir.includes("-");
		const resetW = isCorner || dir === "left" || dir === "right";
		const resetH = isCorner || dir === "top" || dir === "bottom";
		// Also drops the size mirrored from `width` or `height`,
		// which hands the axis back to page CSS or its natural size.
		if (resetW) {
			this.#setSize("width", null);
			this.#setSizeVar("width", null);
		}
		if (resetH) {
			this.#setSize("height", null);
			this.#setSizeVar("height", null);
		}
	};

	#onHandlePointerDown = (e: PointerEvent) => {
		const dir = this.#handleFromEvent(e);
		if (!dir) return;
		if (e.button !== 0) return;
		// Synthetic double-tap -> handle reset, since touch devices never
		// fire `dblclick`. 2 pointerdowns on the same handle within
		// 350ms and ~24px count as a tap-tap.
		const now = performance.now();
		const dx = e.clientX - this.#lastTap.x;
		const dy = e.clientY - this.#lastTap.y;
		if (this.#lastTap.handle === dir && now - this.#lastTap.time < 350 && Math.hypot(dx, dy) < 24) {
			this.#lastTap = { time: 0, handle: null, x: 0, y: 0 };
			this.#onHandleDblClick(e);
			return;
		}
		this.#lastTap = { time: now, handle: dir, x: e.clientX, y: e.clientY };
		e.preventDefault();
		const r = this.getBoundingClientRect();
		this.#active = {
			handle: dir,
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startW: r.width,
			startH: r.height,
		};
		// Pin pixel values so the first move resolves cleanly even when the
		// host was previously sized by the surrounding layout.
		// Pin only the axis this handle controls; pinning the other axis freezes
		// content-driven growth (a width drag would lock the height and a
		// taller layout could no longer stretch the host). Mirrors onPointerMove.
		const setW = dir !== "top" && dir !== "bottom";
		const setH = dir !== "left" && dir !== "right";
		if (setW) {
			this.#setSize("width", `${r.width}px`, true);
			this.#setSizeVar("width", `${r.width}px`, true);
		}
		if (setH) {
			this.#setSize("height", `${r.height}px`, true);
			this.#setSizeVar("height", `${r.height}px`, true);
		}
		this.#setDragState(dir);
		holdCursor(CURSOR_BY_HANDLE[dir]);
		(e.currentTarget as Element).setPointerCapture?.(e.pointerId);
		document.addEventListener("pointermove", this.#onPointerMove);
		document.addEventListener("pointerup", this.#onPointerUp);
		document.addEventListener("pointercancel", this.#onPointerUp);
		this.dispatchEvent(new CustomEvent("neo-resizable-start", { bubbles: true }));
	};

	#onPointerMove = (e: PointerEvent) => {
		if (!this.#active || e.pointerId !== this.#active.pointerId) return;
		const dx = e.clientX - this.#active.startX;
		const dy = e.clientY - this.#active.startY;
		const h = this.#active.handle;
		let w = this.#active.startW;
		let ht = this.#active.startH;
		if (h.includes("right")) w = this.#active.startW + dx;
		if (h.includes("left")) w = this.#active.startW - dx;
		if (h.includes("bottom")) ht = this.#active.startH + dy;
		if (h.includes("top")) ht = this.#active.startH - dy;

		// Only set the axis this handle controls; otherwise an edge drag
		// would lock the other axis and freeze content-driven growth.
		const setW = h !== "top" && h !== "bottom";
		const setH = h !== "left" && h !== "right";
		if (setW) this.#setSize("width", `${this.#snapToStep(Math.max(0, w), "step-horizontal")}px`, true);
		if (setH) this.#setSize("height", `${this.#snapToStep(Math.max(0, ht), "step-vertical")}px`, true);

		const r = this.getBoundingClientRect();
		// CSS min/max constraints can clamp the host away from the raw
		// pointer-derived width/height. Publish the used size so children sized by
		// --neo-resizable-* stay aligned with the actual handle edge.
		if (setW) this.#setSizeVar("width", `${r.width}px`, true);
		if (setH) this.#setSizeVar("height", `${r.height}px`, true);
		this.dispatchEvent(
			new CustomEvent("neo-resizable-resize", {
				bubbles: true,
				detail: { width: r.width, height: r.height },
			}),
		);
	};

	// Snap a pixel size to the axis step grid (origin 0, which puts the size
	// on a multiple of the step). A missing or non-positive step disables snapping.
	// CSS min/max still clamp the snapped value afterward.
	#snapToStep(px: number, attr: "step-horizontal" | "step-vertical"): number {
		const step = num(this.getAttribute(attr), 0);
		if (step <= 0) return px;
		return Math.round(px / step) * step;
	}

	#onPointerUp = (e: PointerEvent) => {
		if (!this.#active || e.pointerId !== this.#active.pointerId) return;
		this.#endDrag();
	};

	// `resizing` plus the active handle's own state, which lets the cursor
	// rules pick the axis. Custom states, not attributes, because a morph
	// mid-drag would strip attributes and drop the selection lock and cursor.
	#setDragState(dir: Handle | null): void {
		setState(this.#internals, "resizing", dir !== null);
		for (const h of ALL_HANDLES) setState(this.#internals, `handle-${h}`, h === dir);
	}

	#endDrag() {
		if (!this.#active) return;
		releaseCursor(CURSOR_BY_HANDLE[this.#active.handle]);
		this.#active = null;
		this.#setDragState(null);
		document.removeEventListener("pointermove", this.#onPointerMove);
		document.removeEventListener("pointerup", this.#onPointerUp);
		document.removeEventListener("pointercancel", this.#onPointerUp);
		this.dispatchEvent(new CustomEvent("neo-resizable-end", { bubbles: true }));
	}
}

if (!customElements.get("neo-resizable")) {
	customElements.define("neo-resizable", NeoResizable);
}
