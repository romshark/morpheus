// Triggerless, keyboard-navigable menu panel; its direct children are the
// rows. A host opens and anchors it, either a <neo-button> trigger or a
// <neo-contextmenu> via openAtPoint. neo-menu owns all menu behavior so
// the hosts don't duplicate any of it.

import { setAriaRef } from "../aria-ref";
import { boolAttr, openCommand } from "../command";
import { setState } from "../internal-state";
import { isMenuLengthAttr, keyMenuLengths } from "../menu-length-sheet";
import {
	findRow,
	isRowEnabled,
	menuRows,
	type RowKey,
	rowPath,
	setTabStop,
	siblingRow,
	skipEntryTransition,
} from "../menu-rows";
import { observeManagedAttrs, setAttrIfChanged } from "../neo-morph-resilient";
import { type Placement, positionPanel, resolveCssLengthPx, resolveCssLengthPxOrContent } from "../neo-position";
import { eventEnters, isIndependentBoundaryScroll, scopingBoundary } from "../shadow-utils";

let nextId = 0;

const PUSH_MEDIA_QUERY = "(hover: none) and (pointer: coarse), (max-width: 36rem)";

export class NeoMenu extends HTMLElement {
	static readonly observedAttributes = [
		"open",
		"mode",
		"placement",
		"screen-offset",
		"clamp-placement",
		"min-fit-height",
		"min-fit-width",
	];

	panel: HTMLElement | null = null;

	// trigger: the parent <neo-button>, or null when context-menu-hosted.
	// anchorEl: positionPanel's reference (the button, or pointAnchor).
	trigger: HTMLElement | null = null;
	returnFocusEl: HTMLElement | null = null;
	#hostEl: HTMLElement | null = null;
	#anchorEl: HTMLElement | null = null;
	#pointAnchor: HTMLElement | null = null;
	#internals: ElementInternals;
	#push = false;
	// aria-haspopup on the trigger is this menu's only where the server rendered
	// none. Kept per trigger, because a morph strips it and the next sync restores it.
	#haspopupTrigger: HTMLElement | null = null;
	#ownsHaspopup = false;

	#childObserver: MutationObserver | null = null;
	#hostObserver: MutationObserver | null = null;
	#triggerObserver: MutationObserver | null = null;
	#ready = false;
	#rebuilding = false;
	#pushMQL: MediaQueryList | null = null;
	// Rendered open state; `open` is its reflection (see command).
	// Survives a morph strip; cleared only by a genuine dismissal.
	#openIntent = false;
	// Guards reflective attribute writes so they aren't read as commands.
	#reflectingOpen = false;
	// The row that last held focus and the submenus around it, which a morph replaces.
	#focusPath: RowKey[] = [];
	// A morph puts new rows under a resting mouse, which fires mouseover and mouseenter
	// and would move focus there. Set until the mouse really moves.
	hoverPaused = false;
	#restingMouse: { x: number; y: number } | null = null;
	// Set after a morph until the row has focus again.
	#restoringFocus = false;

	constructor() {
		super();
		this.#internals = this.attachInternals();
	}

	connectedCallback() {
		if (this.#ready) return;
		// On connect, an explicit open/close command is obeyed; an absent
		// one keeps prior intent (persists across reconnect/morph).
		// Reflected before #bindStructure mirrors it into aria-expanded,
		// because a close command left on the host defeats the
		// `:not([open])` CSS.
		const cmd = openCommand(this);
		if (cmd === "open") this.#openIntent = true;
		else if (cmd === "close") this.#openIntent = false;
		if (this.#openIntent) this.#reflectOpen();
		else this.#reflectClose();
		if (!this.#bindStructure()) return;

		this.addEventListener("focusin", this.#onItemFocusIn);
		this.addEventListener("neo-submenu-close", this.#onSubmenuClose);
		document.addEventListener("pointerdown", this.#onDocPointerDown, true);
		document.addEventListener("focusin", this.#onDocFocusIn, true);
		window.addEventListener("resize", this.#reposition);
		// Dismiss on scroll, because a fixed panel detaches from its anchor.
		// Capture phase to catch ancestor scrolls too.
		window.addEventListener("scroll", this.#onScroll, true);

		// A Datastar fat-morph re-emits the rows as direct children and
		// deletes our generated panel wrapper; rebind in place.
		this.#hostObserver = new MutationObserver(() => this.#checkForReset());
		this.#hostObserver.observe(this, { childList: true });

		if (typeof window.matchMedia === "function") {
			this.#pushMQL = window.matchMedia(PUSH_MEDIA_QUERY);
			this.#pushMQL.addEventListener("change", this.#onPushMQChange);
		}
		this.#applyEffectiveMode();
		keyMenuLengths(this);
		this.#ready = true;
	}

	// State -> attribute, guarded so it isn't read back as a command.
	#reflectOpen(): void {
		if (this.hasAttribute("open")) return;
		this.#reflectingOpen = true;
		try {
			this.setAttribute("open", "");
		} finally {
			this.#reflectingOpen = false;
		}
	}

	#reflectClose(): void {
		if (!this.hasAttribute("open")) return;
		this.#reflectingOpen = true;
		try {
			this.removeAttribute("open");
		} finally {
			this.#reflectingOpen = false;
		}
	}

	// Side effects run on intent transitions, not attribute presence.
	#applyOpen(opts: { silent?: boolean } = {}): void {
		const wasOpen = this.#openIntent;
		this.#openIntent = true;
		this.#reflectOpen();
		this.#syncTriggerAria();
		this.#position();
		this.#focusFirst();
		if (!wasOpen && !opts.silent) {
			this.dispatchEvent(new CustomEvent("neo-menu-open", { bubbles: true }));
		}
	}

	#applyClose(opts: { silent?: boolean } = {}): void {
		const wasOpen = this.#openIntent;
		this.#openIntent = false;
		this.#reflectClose();
		this.#syncTriggerAria();
		this.querySelectorAll<HTMLElement>("neo-submenu[open]").forEach((s) => {
			const hide = (s as NeoSubmenuLike).hide;
			if (typeof hide === "function") hide.call(s);
		});
		if (wasOpen && !opts.silent) {
			this.dispatchEvent(new CustomEvent("neo-menu-close", { bubbles: true }));
		}
	}

	// Wrap direct children into the panel, resolve the host, and wire
	// the trigger when button-hosted. Idempotent.
	#bindStructure(): boolean {
		this.#unbindStructure();

		let panel = this.querySelector<HTMLElement>(":scope > [data-neo-menu-panel]");
		if (!panel) {
			panel = document.createElement("div");
			panel.setAttribute("data-neo-menu-panel", "");
			panel.setAttribute("role", "menu");
			panel.setAttribute("tabindex", "-1");
			// biome-ignore lint/plugin/no-id-write: generated panel
			panel.id = `neo-menu-${++nextId}`;
			this.appendChild(panel);
		}
		this.#adoptRows(panel);
		this.panel = panel;

		// Resolve the host. The contract is a direct child of the host, which
		// makes the parent element the host; closest() tolerates a wrapper
		// element.
		const host = (this.parentElement?.closest("neo-button, neo-contextmenu") as HTMLElement | null) ?? null;
		this.#hostEl = host;

		if (host && host.localName === "neo-button") {
			// Button is the trigger + anchor.
			this.trigger = host;
			this.returnFocusEl = host;
			this.#anchorEl = host;
			if (host !== this.#haspopupTrigger) {
				this.#haspopupTrigger = host;
				this.#ownsHaspopup = !host.hasAttribute("aria-haspopup");
			}
			this.#syncTriggerAria();
			this.#triggerObserver = observeManagedAttrs(host, TRIGGER_ARIA, this.#syncTriggerAria);
			host.addEventListener("click", this.#onTriggerClick);
			host.addEventListener("keydown", this.#onTriggerKeyDown);
		}
		// context-menu host: it calls openAtPoint() and sets returnFocusEl;
		// no trigger listeners here. unbindStructure() cleared anchorEl;
		// the point span survives rebinds. Restore it or a post-morph
		// reposition snaps to 0,0.
		if (!this.#anchorEl && this.#pointAnchor) {
			this.#anchorEl = this.#pointAnchor;
		}

		panel.addEventListener("keydown", this.#onPanelKeyDown);
		panel.addEventListener("mouseover", this.#onPanelMouseOver);
		panel.addEventListener("neo-menuitem-select", this.#onItemSelect);

		this.#childObserver = new MutationObserver(() => this.#refreshItems());
		this.#childObserver.observe(panel, { childList: true });
		this.#refreshItems();
		// The host's trigger links to the panel, which can upgrade after the
		// host binds or be rebuilt after a morph.
		if (host?.localName === "neo-contextmenu") (host as HTMLElement & { menuBound?: () => void }).menuBound?.();
		return true;
	}

	#unbindStructure() {
		this.trigger?.removeEventListener("click", this.#onTriggerClick);
		this.trigger?.removeEventListener("keydown", this.#onTriggerKeyDown);
		this.#triggerObserver?.disconnect();
		this.#triggerObserver = null;
		this.panel?.removeEventListener("keydown", this.#onPanelKeyDown);
		this.panel?.removeEventListener("mouseover", this.#onPanelMouseOver);
		this.panel?.removeEventListener("neo-menuitem-select", this.#onItemSelect);
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.trigger = null;
		this.#hostEl = null;
		this.#anchorEl = null;
		this.panel = null;
	}

	// Everything that isn't the panel is a row; move it inside.
	#adoptRows(panel: HTMLElement): void {
		let next: ChildNode | null = this.firstChild;
		while (next) {
			const after = next.nextSibling;
			if (next !== panel) panel.appendChild(next);
			next = after;
		}
	}

	#checkForReset() {
		if (this.#rebuilding) return;
		// Panel no longer a direct child = morph-reset; an in-panel edit
		// keeps it and refreshItems handles that. Rows beside an intact panel
		// come from the parser, after a blocking script ahead of the markup
		// ran connectedCallback at the start tag, before the rows existed.
		if (this.panel && this.panel.parentElement === this) {
			this.#adoptRows(this.panel);
			return;
		}
		this.#rebuilding = true;
		try {
			this.#bindStructure();
			this.#applyEffectiveMode();
			// The morph stripped `open`; bindStructure already re-projected
			// the new authored rows. Act on intent, not the attribute.
			if (this.#openIntent) {
				this.#reflectOpen();
				if (this.panel) skipEntryTransition(this.panel);
				this.#position();
				this.restoreRows();
			}
		} finally {
			this.#rebuilding = false;
		}
	}

	disconnectedCallback() {
		this.#unbindStructure();
		this.removeEventListener("focusin", this.#onItemFocusIn);
		this.removeEventListener("neo-submenu-close", this.#onSubmenuClose);
		this.#resumeHover();
		document.removeEventListener("pointerdown", this.#onDocPointerDown, true);
		document.removeEventListener("focusin", this.#onDocFocusIn, true);
		window.removeEventListener("resize", this.#reposition);
		window.removeEventListener("scroll", this.#onScroll, true);
		this.#hostObserver?.disconnect();
		this.#hostObserver = null;
		this.#pushMQL?.removeEventListener("change", this.#onPushMQChange);
		this.#pushMQL = null;
		this.#pointAnchor?.remove();
		this.#pointAnchor = null;
		this.#ready = false;
	}

	attributeChangedCallback(name: string) {
		if (!this.#ready) return;
		if (name !== "open") {
			this.#onConfigChanged(name);
			return;
		}
		if (this.#reflectingOpen) return;
		const cmd = openCommand(this);
		if (cmd === null) {
			// Absent: keep state; re-assert for `[open]` CSS. checkForReset
			// repositions the rebuilt panel.
			if (this.#openIntent) this.#reflectOpen();
			return;
		}
		if (cmd === "open") this.#applyOpen();
		else this.#applyClose();
	}

	#onConfigChanged(name: string): void {
		if (name === "mode") {
			this.#applyEffectiveMode();
			return;
		}
		if (isMenuLengthAttr(name)) keyMenuLengths(this);
		if (this.hasAttribute("open")) this.#position();
	}

	// configSource returns the element whose `name` attribute configures this
	// menu, which is the menu when it carries the attribute, else its
	// <neo-contextmenu> host.
	configSource(name: string): Element {
		const host = this.#hostEl;
		if (this.hasAttribute(name) || host?.localName !== "neo-contextmenu") return this;
		return host;
	}

	// hostConfigChanged is called by the <neo-contextmenu> host when an
	// attribute it configures the menu with changes.
	hostConfigChanged(name: string): void {
		if (this.#ready) this.#onConfigChanged(name);
	}

	// pushMode reports whether submenus replace the parent panel instead of
	// flying out. CSS reads it as :state(push).
	get pushMode(): boolean {
		return this.#push;
	}

	#applyEffectiveMode(): void {
		const requested = this.configSource("mode").getAttribute("mode") ?? "auto";
		this.#push = requested === "push" || (requested !== "cascade" && this.#pushMQL?.matches === true);
		setState(this.#internals, "push", this.#push);
	}

	#onPushMQChange = () => {
		this.#applyEffectiveMode();
		if (this.hasAttribute("open")) this.#position();
	};

	#syncTriggerAria = (): void => {
		const t = this.trigger;
		if (!t || !this.panel) return;
		if (this.#ownsHaspopup) setAttrIfChanged(t, "aria-haspopup", "menu");
		setAriaRef(t, "aria-controls", [this.panel]);
		setAttrIfChanged(t, "aria-expanded", String(this.#openIntent));
	};

	show(): void {
		if (!this.#openIntent) this.#applyOpen();
	}

	hide(): void {
		this.#applyClose();
	}

	toggle(): void {
		if (this.#openIntent) this.#applyClose();
		else this.#applyOpen();
	}

	// Open anchored at a viewport point (the context-menu entry path).
	// A fixed 1px element feeds the shared positionPanel unchanged.
	openAtPoint(x: number, y: number): void {
		if (!this.#pointAnchor) {
			const a = document.createElement("span");
			a.setAttribute("aria-hidden", "true");
			a.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none;";
			document.body.appendChild(a);
			this.#pointAnchor = a;
		}
		this.#pointAnchor.style.left = `${Math.round(x)}px`;
		this.#pointAnchor.style.top = `${Math.round(y)}px`;
		this.#anchorEl = this.#pointAnchor;
		// applyOpen repositions+refocuses whether or not it was already
		// open (re-open at a new point), and only emits neo-menu-open on
		// a real closed->open transition.
		this.#applyOpen();
	}

	// Read live, because `disabled` can change at runtime.
	get #items(): HTMLElement[] {
		return menuRows(this.panel).filter(isRowEnabled);
	}

	#setRovingTabindex(active: HTMLElement | undefined): void {
		setTabStop(menuRows(this.panel), active);
	}

	#refreshItems(): void {
		this.#setRovingTabindex(this.#items[0]);
	}

	#focusFirst(): void {
		if (this.#items.length === 0) return;
		this.#setRovingTabindex(this.#items[0]);
		// preventScroll: the panel is already in view, and a focus-induced
		// scroll would self-dismiss (scroll closes the menu).
		requestAnimationFrame(() => this.#items[0]?.focus({ preventScroll: true }));
	}

	// restoreRows reopens the submenus around the row that had focus before a morph
	// and focuses that row, or the first one of its panel if it is gone.
	// A <neo-submenu> calls it when the morph rebuilt only the submenu.
	restoreRows(): void {
		if (!this.#openIntent || !this.panel?.isConnected) return;
		this.#pauseHover();
		let rows = menuRows(this.panel);
		let target = rows.find(isRowEnabled);
		for (const key of this.#focusPath) {
			const row = findRow(rows.filter(isRowEnabled), key);
			target = row ?? rows.find(isRowEnabled);
			setTabStop(rows, target);
			// One that stayed open has a new panel without a position.
			for (const r of rows) if (r !== row && r.matches("neo-submenu[open]")) (r as NeoSubmenuLike).resume?.();
			const submenu = row as NeoSubmenuLike | undefined;
			if (!key.open || !submenu?.resume?.()) break;
			rows = submenu.rows ?? [];
		}
		if (!target) return;
		const focused = target;
		this.#restoringFocus = true;
		requestAnimationFrame(() => {
			this.#restoringFocus = false;
			focused.focus({ preventScroll: true });
		});
	}

	#onItemFocusIn = (e: FocusEvent) => {
		this.#focusPath = rowPath(e.target as Element, this);
	};

	// Closing a submenu can leave focus nowhere, which fires no focusin.
	#onSubmenuClose = (e: Event) => {
		const closed = rowPath(e.target as Element, this);
		const key = this.#focusPath[closed.length - 1];
		if (!key || key.name !== closed[closed.length - 1].name) return;
		key.open = false;
		this.#focusPath.length = closed.length;
	};

	#moveFocus(delta: 1 | -1): void {
		const next = siblingRow(menuRows(this.panel), delta);
		if (!next) return;
		this.#setRovingTabindex(next);
		next.focus();
	}

	#onTriggerClick = (e: MouseEvent) => {
		if (this.panel && e.target instanceof Node && this.panel.contains(e.target)) return;
		e.preventDefault();
		this.toggle();
	};

	#onTriggerKeyDown = (e: KeyboardEvent) => {
		// <neo-button> already turns Enter/Space into a click (-> toggle);
		// handling them here too would double-fire. ArrowDown only.
		if (e.key === "ArrowDown") {
			e.preventDefault();
			this.show();
		}
	};

	#onPanelKeyDown = (e: KeyboardEvent) => {
		const active = document.activeElement;
		if (!active || !this.panel?.contains(active)) return;
		const deepestPanel = active.closest("[data-neo-menu-panel], [data-neo-submenu-panel]");
		if (deepestPanel !== this.panel) return;

		let handled = false;
		switch (e.key) {
			case "ArrowDown":
				this.#moveFocus(+1);
				handled = true;
				break;
			case "ArrowUp":
				this.#moveFocus(-1);
				handled = true;
				break;
			case "Home":
				if (this.#items[0]) {
					this.#setRovingTabindex(this.#items[0]);
					this.#items[0].focus();
				}
				handled = true;
				break;
			case "End":
				if (this.#items.length > 0) {
					const last = this.#items[this.#items.length - 1];
					this.#setRovingTabindex(last);
					last.focus();
				}
				handled = true;
				break;
			case "Escape":
				this.hide();
				this.returnFocusEl?.focus();
				handled = true;
				break;
		}
		if (handled) {
			e.preventDefault();
			e.stopPropagation();
		}
	};

	#pauseHover(): void {
		this.hoverPaused = true;
		this.#restingMouse = null;
		// Capture phase, ahead of the hover handlers of the panels.
		document.addEventListener("mouseover", this.#onMouse, true);
		document.addEventListener("mousemove", this.#onMouse, true);
	}

	#resumeHover(): void {
		this.hoverPaused = false;
		document.removeEventListener("mouseover", this.#onMouse, true);
		document.removeEventListener("mousemove", this.#onMouse, true);
	}

	#onMouse = (e: MouseEvent) => {
		const last = this.#restingMouse;
		this.#restingMouse = { x: e.clientX, y: e.clientY };
		if (last && (last.x !== e.clientX || last.y !== e.clientY)) this.#resumeHover();
	};

	#onPanelMouseOver = (e: MouseEvent) => {
		if (this.hoverPaused) return;
		const target = e.target instanceof Element ? e.target : null;
		const eventPanel = target?.closest("[data-neo-menu-panel], [data-neo-submenu-panel]");
		if (eventPanel !== this.panel) return;

		let item: Element | null = target;
		while (item && item.parentElement !== this.panel) item = item.parentElement;
		if (!(item instanceof HTMLElement) || !this.#items.includes(item)) return;
		if (this.#push) {
			// Push opens submenus on click, not hover. Skip the open submenu,
			// because its pushed panel owns its own hover focus and
			// refocusing its trigger here would conflict with that.
			if (item.tagName === "NEO-SUBMENU" && item.hasAttribute("open")) return;
		} else {
			for (const it of this.#items) {
				if (it !== item && it.tagName === "NEO-SUBMENU" && it.hasAttribute("open")) {
					(it as NeoSubmenuLike).hide?.();
				}
			}
			if (item.tagName === "NEO-SUBMENU" && !item.hasAttribute("open")) {
				(item as NeoSubmenuLike).show?.();
			}
		}
		// Roving focus follows the pointer in both modes; without it the
		// visual focus stays on the previously focused row and a hovered
		// item lights up alongside it.
		if (document.activeElement !== item && this.panel?.contains(item)) {
			item.focus({ preventScroll: true });
		}
	};

	#onItemSelect = () => {
		this.hide();
		this.returnFocusEl?.focus();
	};

	#onDocPointerDown = (e: PointerEvent) => {
		if (!this.hasAttribute("open")) return;
		const t = e.target as Node;
		if (this.contains(t)) return; // press inside the menu subtree
		// Button host: its click handler toggles; pre-closing here would
		// let that toggle re-open the menu.
		if (this.trigger && this.#hostEl?.contains(t)) return;
		// Context-menu host: only a right-click survives (neo-contextmenu
		// repositions on it); any other press dismisses, like a native menu.
		if (!this.trigger && e.button === 2 && this.#hostEl?.contains(t)) {
			const target = t instanceof Element ? t : t.parentNode instanceof Element ? t.parentNode : null;
			if (target?.closest("neo-contextmenu") === this.#hostEl) return;
		}
		// Scoped light-dismiss: inside a <neo-boundary>, ignore presses
		// outside it (e.g. surrounding UI controlling the menu).
		const boundary = scopingBoundary(this, "dismiss");
		if (boundary && !eventEnters(e, boundary)) return;
		this.hide();
	};

	#onDocFocusIn = (e: FocusEvent) => {
		// An enclosing dialog that recovers from the same morph focuses its first
		// control, which is not the user leaving the menu.
		if (!this.hasAttribute("open") || this.#restoringFocus) return;
		const t = e.target as Node;
		if (this.contains(t) || this.#hostEl?.contains(t)) return;
		const boundary = scopingBoundary(this, "dismiss");
		if (boundary && !eventEnters(e, boundary)) return;
		this.hide();
	};

	#reposition = () => {
		if (this.hasAttribute("open")) this.#position();
	};

	// Capture-phase window listener sees every scroll. Dismiss only when
	// the scroller is an ancestor of the anchor, which is when it carries
	// the anchor away and the fixed panel detaches.
	#onScroll = (e: Event) => {
		if (!this.hasAttribute("open")) return;
		const target = e.target as Node | null;
		if (target && this.contains(target)) return;
		const ref = this.trigger ?? this.#hostEl ?? this.#anchorEl;
		const scroller =
			target === document || target === document.documentElement
				? document.documentElement
				: target instanceof Element
					? target
					: null;
		if (!ref || !scroller?.contains(ref)) return;
		// Scoped scroll: only independent outside scrollers follow. Inside
		// scrollers, and ancestor scrollers that carry the boundary, dismiss.
		const sb = scopingBoundary(this, "scroll");
		if (sb && isIndependentBoundaryScroll(sb, scroller)) {
			this.#position();
			return;
		}
		this.hide();
	};

	#position(): void {
		if (!this.#anchorEl || !this.panel) return;
		const placement = (this.getAttribute("placement") as Placement | null) ?? "bottom-start";
		const minFitHeight = resolveCssLengthPxOrContent(this, "--neo-menu-min-fit-height", "content");
		const minFitWidth = resolveCssLengthPxOrContent(this, "--neo-menu-min-fit-width", "content");
		const edgeOffset = resolveCssLengthPx(this, "--neo-menu-screen-offset");
		positionPanel(this.#anchorEl, this.panel, placement, edgeOffset, 4, {
			clamp: boolAttr(this.configSource("clamp-placement"), "clamp-placement", false),
			boundaryContext: this,
			minFitHeight,
			minFitWidth,
		});
	}
}

/** Structural type for <neo-submenu> bits used here; keeps the import
 *  graph one-directional. */
interface NeoSubmenuLike extends HTMLElement {
	show?: () => void;
	hide?: () => void;
	resume?: () => boolean;
	rows?: HTMLElement[];
}

const TRIGGER_ARIA = ["aria-haspopup", "aria-controls", "aria-expanded"];

if (!customElements.get("neo-menu")) {
	customElements.define("neo-menu", NeoMenu);
}
