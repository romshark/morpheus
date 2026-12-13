import { boolAttr, warnBadAxis } from "../command";
import { logicalArrow } from "../direction";
import { armReady } from "../internal-state";
import { setAttrIfChanged } from "../neo-morph-resilient";

export class NeoButtonGroup extends HTMLElement {
	static readonly observedAttributes = ["value"];

	#internals = this.attachInternals();
	#disarm: (() => void) | null = null;
	#segmented = false;
	// Whether `role` is the group's own default rather than the server's.
	#ownsRole = false;
	#ready = false;
	#applyingValue = false;
	#childObserver: MutationObserver | null = null;
	// Value of the segment that last held focus, for restoration after a morph.
	#focusedValue: string | null = null;
	// Source of truth for the selected segment, kept reflected to `value`.
	// A morph that strips `value` keeps this and re-reflects it (command
	// keep-on-absent contract); internal reads stay correct.
	#valueIntent: string | null = null;

	connectedCallback() {
		warnBadAxis(this);
		this.#segmented = false;
		this.#valueIntent = this.getAttribute("value");
		this.addEventListener("click", this.#onClick);
		if (this.hasAttribute("value")) this.#enterSegmented();

		// Re-sync segmented ARIA / roving tabindex on button add / remove /
		// reorder (Datastar morph, dynamic option lists), on child
		// value/disabled changes and on a morph stripping the ARIA the sync
		// writes. Children are queried live, never cached, which means an
		// in-place child morph can't strand selection on stale nodes.
		this.#childObserver = new MutationObserver(() => {
			if (!this.#segmented) return;
			this.#syncSegmentedAttrs();
			// A morph re-creates the segments, blurring the focused one to
			// <body>; reseat it after the roving state is re-stamped.
			this.#restoreFocusIfLost();
		});
		this.#childObserver.observe(this, {
			childList: true,
			subtree: true,
			attributes: true,
			// The sync writes only changed values, and it gives a disabled
			// segment the same tabindex "-1" as neo-button's own DisabledFocus,
			// which lets both observe tabindex without a ping-pong.
			attributeFilter: ["disabled", "value", "aria-disabled", "role", "aria-checked", "tabindex"],
		});

		this.#ready = true;
		if (this.#segmented) this.#syncSegmentedAttrs();
		this.#disarm = armReady(this.#internals);
	}

	// A value makes the group segmented, at connect or when a binding or
	// morph adds one later.
	#enterSegmented() {
		this.#segmented = true;
		this.#ownsRole = !this.hasAttribute("role") || this.getAttribute("role") === "radiogroup";
		this.addEventListener("keydown", this.#onKeyDown);
		this.addEventListener("focusin", this.#onFocusIn);
		this.addEventListener("focusout", this.#onFocusOut);
	}

	disconnectedCallback() {
		this.removeEventListener("click", this.#onClick);
		this.removeEventListener("keydown", this.#onKeyDown);
		this.removeEventListener("focusin", this.#onFocusIn);
		this.removeEventListener("focusout", this.#onFocusOut);
		this.#childObserver?.disconnect();
		this.#childObserver = null;
		this.#ready = false;
		this.#disarm?.();
		this.#disarm = null;
	}

	// Reseat focus on the segment whose value matches focusedValue if a
	// morph blurred it to <body>. Drops the target when the segment is gone.
	#restoreFocusIfLost() {
		if (this.#focusedValue === null) return;
		if (this.contains(document.activeElement)) return;
		const ae = document.activeElement;
		if (ae && ae !== document.body) return;
		const btn = this.#buttons().find((b) => b.getAttribute("value") === this.#focusedValue);
		if (!btn || !this.contains(btn)) {
			this.#focusedValue = null;
			return;
		}
		btn.focus();
	}

	#onFocusIn = (e: FocusEvent) => {
		const btn = this.#buttons().find((b) => b === e.target || b.contains(e.target as Node));
		this.#focusedValue = btn ? btn.getAttribute("value") : null;
	};

	#onFocusOut = (e: FocusEvent) => {
		const next = e.relatedTarget as Node | null;
		if (next && this.contains(next)) return;
		if (next) {
			this.#focusedValue = null;
			return;
		}
		// Blur to nothing. A morph strips the segment's tabindex in place
		// (absent at this synchronous focusout) and neo-button re-adds one async.
		// Reseat focus once it has. A genuine click-away leaves the tabindex intact
		// and ends the tracking.
		const btn = this.#buttons().find((b) => b === e.target || b.contains(e.target as Node));
		if (btn && !btn.hasAttribute("tabindex")) {
			queueMicrotask(() => {
				if (this.contains(document.activeElement)) return;
				this.#syncSegmentedAttrs();
				this.#restoreFocusIfLost();
			});
			return;
		}
		queueMicrotask(() => {
			if (this.contains(document.activeElement)) return;
			this.#focusedValue = null;
		});
	};

	attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null) {
		if (!this.#ready || name !== "value") return;
		// Our own re-reflect write (writeValue / keep-on-absent); not a command.
		if (this.#applyingValue) return;
		if (!this.#segmented) {
			if (newValue === null) return;
			this.#enterSegmented();
		}
		if (newValue === null) {
			// Fat morph dropped `value`. Not a command; keep the current
			// selection and re-reflect it so the attribute stays the state
			// mirror and internal getAttribute("value") reads stay correct.
			this.#writeValue(this.#valueIntent);
			return;
		}
		// Adopt an explicit value="x" (incl. value="").
		this.#valueIntent = newValue;
		this.#syncSegmentedAttrs();
	}

	get value(): string | null {
		return this.#valueIntent;
	}

	set value(v: string | null) {
		this.#writeValue(v);
	}

	// Single writer. Intent is the source of truth, reflected to `value`
	// (guarded so the reflection isn't read back as a command), then synced.
	#writeValue(v: string | null) {
		this.#valueIntent = v;
		this.#applyingValue = true;
		if (v === null) this.removeAttribute("value");
		else this.setAttribute("value", v);
		this.#applyingValue = false;
		this.#syncSegmentedAttrs();
	}

	/** Direct element children, queried live (never cached, since a morph
	 * can replace/reorder them while the host stays connected). */
	#buttons(): HTMLElement[] {
		return Array.from(this.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
	}

	#syncSegmentedAttrs() {
		if (this.#ownsRole) setAttrIfChanged(this, "role", "radiogroup");
		const value = this.#valueIntent;
		const buttons = this.#buttons();
		const focusable = this.#focusableButtons();
		const checked = buttons.find((b) => value !== null && b.getAttribute("value") === value);
		// 1 tab stop, the checked segment, else the first focusable one.
		const stop = checked && focusable.includes(checked) ? checked : (focusable[0] ?? null);
		for (const btn of buttons) {
			setAttrIfChanged(btn, "role", "radio");
			setAttrIfChanged(btn, "aria-checked", String(btn === checked));
			setAttrIfChanged(btn, "tabindex", btn === stop ? "0" : "-1");
		}
	}

	#focusableButtons(): HTMLElement[] {
		return this.#buttons().filter((b) => !boolAttr(b, "disabled", false) && b.getAttribute("aria-disabled") !== "true");
	}

	#onClick = (e: MouseEvent) => {
		if (!this.#segmented) return;
		const btn = this.#buttons().find((b) => b === e.target || b.contains(e.target as Node));
		if (!btn) return;
		if (boolAttr(btn, "disabled", false) || btn.getAttribute("aria-disabled") === "true") {
			return;
		}
		const value = btn.getAttribute("value");
		if (value === null) return;
		this.#select(value);
	};

	#onKeyDown = (e: KeyboardEvent) => {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
		const items = this.#focusableButtons();
		if (items.length === 0) return;
		const active = document.activeElement as HTMLElement | null;
		const currentIdx = items.indexOf(active as HTMLElement);

		let nextIdx = -1;
		switch (logicalArrow(this, e.key)) {
			case "ArrowLeft":
			case "ArrowUp":
				nextIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
				break;
			case "ArrowRight":
			case "ArrowDown":
				nextIdx = currentIdx < 0 || currentIdx >= items.length - 1 ? 0 : currentIdx + 1;
				break;
			case "Home":
				nextIdx = 0;
				break;
			case "End":
				nextIdx = items.length - 1;
				break;
			default:
				return;
		}

		e.preventDefault();
		const next = items[nextIdx];
		next.focus();
		if (boolAttr(this, "auto-activate", false)) {
			const v = next.getAttribute("value");
			if (v !== null) this.#select(v);
		}
	};

	#select(value: string) {
		if (this.#valueIntent === value) return;
		this.#writeValue(value);
		this.dispatchEvent(
			new CustomEvent("neo-buttongroup-change", {
				bubbles: true,
				detail: { value },
			}),
		);
	}
}

if (!customElements.get("neo-buttongroup")) {
	customElements.define("neo-buttongroup", NeoButtonGroup);
}
