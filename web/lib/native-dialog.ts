import { type AriaRef, setAriaRef } from "./aria-ref";
import { observeManagedAttrs, setAttrIfChanged } from "./neo-morph-resilient";

const TRIGGER_ATTRS = ["aria-haspopup", "aria-controls", "aria-expanded"];
const DIALOG_ATTRS = ["role", "aria-modal", "aria-labelledby", "aria-describedby"];

// DialogAria links a trigger to its <dialog> and the dialog to its title and
// description parts, and re-applies the links after a morph strips them.
// Without a title or description part, an author's own aria-labelledby or
// aria-describedby stays; only a link this wrote is removed.
export class DialogAria {
	#titleSel: string;
	#descSel: string;
	#expanded: () => boolean;
	#trigger: HTMLElement | null = null;
	#dialog: HTMLDialogElement | null = null;
	#observers: MutationObserver[] = [];
	#ownsLabel = false;
	#ownsDesc = false;

	constructor(titleSel: string, descSel: string, expanded: () => boolean) {
		this.#titleSel = titleSel;
		this.#descSel = descSel;
		this.#expanded = expanded;
	}

	bind(trigger: HTMLElement | null, dialog: HTMLDialogElement): void {
		if (trigger !== this.#trigger || dialog !== this.#dialog) {
			this.disconnect();
			this.#trigger = trigger;
			this.#dialog = dialog;
			if (trigger) this.#observers.push(observeManagedAttrs(trigger, TRIGGER_ATTRS, this.sync));
			this.#observers.push(observeManagedAttrs(dialog, DIALOG_ATTRS, this.sync));
		}
		this.sync();
	}

	sync = (): void => {
		const trigger = this.#trigger;
		const dialog = this.#dialog;
		if (!dialog) return;
		if (trigger) {
			setAttrIfChanged(trigger, "aria-haspopup", "dialog");
			setAriaRef(trigger, "aria-controls", [dialog]);
			setAttrIfChanged(trigger, "aria-expanded", String(this.#expanded()));
		}
		if (!dialog.hasAttribute("role")) dialog.setAttribute("role", "dialog");
		setAttrIfChanged(dialog, "aria-modal", "true");
		this.#ownsLabel = linkPart(dialog, "aria-labelledby", this.#titleSel, this.#ownsLabel);
		this.#ownsDesc = linkPart(dialog, "aria-describedby", this.#descSel, this.#ownsDesc);
	};

	disconnect(): void {
		for (const o of this.#observers) o.disconnect();
		this.#observers = [];
		this.#trigger = null;
		this.#dialog = null;
		this.#ownsLabel = false;
		this.#ownsDesc = false;
	}
}

// Points `name` at the dialog's part and returns whether the link is this
// module's, which decides whether a later pass without the part removes it.
function linkPart(dialog: HTMLElement, name: AriaRef, partSel: string, owned: boolean): boolean {
	const part = dialog.querySelector(partSel);
	if (part) {
		setAriaRef(dialog, name, [part]);
		return true;
	}
	if (owned) dialog.removeAttribute(name);
	return false;
}

// ModalKeeper keeps an open modal <dialog> open and its focus in place through a
// morph. The server markup has no `open` on the <dialog>, which strips it.
export class ModalKeeper {
	#host: HTMLElement;
	#isOpen: () => boolean;
	#showModal: () => void;
	#dialog: HTMLDialogElement | null = null;
	#focused: HTMLElement | null = null;
	#observer = new MutationObserver(() => this.#onOpenChange());

	constructor(host: HTMLElement, isOpen: () => boolean, showModal: () => void) {
		this.#host = host;
		this.#isOpen = isOpen;
		this.#showModal = showModal;
	}

	bind(dialog: HTMLDialogElement): void {
		if (dialog === this.#dialog) return;
		const replaced = this.#dialog !== null;
		this.disconnect();
		this.#dialog = dialog;
		this.#observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
		this.#host.addEventListener("focusin", this.#onFocusIn);
		this.#host.addEventListener("focusout", this.#onFocusOut);
		// The native methods ignore a <dialog> without `open`, which a morph strips.
		for (const name of ["close", "requestClose"] as const) {
			const native = HTMLDialogElement.prototype[name];
			if (!native) continue;
			dialog[name] = (returnValue?: string) => {
				if (!dialog.open && dialog.matches(":modal")) dialog.setAttribute("open", "");
				native.call(dialog, returnValue);
			};
		}
		// A <dialog> that a script moved in the page is still open but not modal.
		if (this.#isOpen() && (replaced || dialog.open)) this.#reopen();
	}

	disconnect(): void {
		this.#observer.disconnect();
		if (this.#dialog) {
			Reflect.deleteProperty(this.#dialog, "close");
			Reflect.deleteProperty(this.#dialog, "requestClose");
		}
		this.#host.removeEventListener("focusin", this.#onFocusIn);
		this.#host.removeEventListener("focusout", this.#onFocusOut);
		this.#dialog = null;
	}

	// Runs in the microtask after the morph. Putting `open` back before the next
	// render keeps focus, selection and scroll position, and replays no transition.
	#onOpenChange(): void {
		const dialog = this.#dialog;
		// A dialog that close() closed no longer matches :modal, a stripped one does.
		if (!dialog || dialog.open || !this.#isOpen() || !dialog.matches(":modal")) return;
		if (this.#focused && !this.#focused.isConnected) this.#reopen();
		else dialog.setAttribute("open", "");
	}

	// showModal() focuses the first control. Focus goes back to the element that
	// had it, or to the one with its id if a morph replaced it.
	#reopen(): void {
		// Read here, because Chrome's focusout for a moved element clears it.
		const focused = this.#focused;
		// Runs after every other observer, because a control can't take focus
		// before it restores the `tabindex` that the morph stripped.
		queueMicrotask(() => {
			const dialog = this.#dialog;
			if (!dialog || !this.#isOpen()) return;
			// showModal() throws on an open <dialog> that isn't modal.
			if (dialog.open && !dialog.matches(":modal")) dialog.removeAttribute("open");
			this.#showModal();
			if (!focused) return;
			if (dialog.contains(focused)) focused.focus();
			else if (focused.id) dialog.querySelector<HTMLElement>(`#${CSS.escape(focused.id)}`)?.focus();
		});
	}

	#onFocusIn = (e: FocusEvent): void => {
		if (e.target instanceof HTMLElement && this.#dialog?.contains(e.target)) this.#focused = e.target;
	};

	#onFocusOut = (e: FocusEvent): void => {
		const from = e.target as Element;
		const next = e.relatedTarget as Node | null;
		if (next) {
			if (!this.#dialog?.contains(next)) this.#focused = null;
			return;
		}
		queueMicrotask(() => {
			// Chrome also fires this for an element that a morph removes.
			if (from.isConnected && !this.#dialog?.contains(document.activeElement)) this.#focused = null;
		});
	};
}

// takeEscape cancels an Escape keydown that no descendant handled and reports
// whether the caller should close. Safari leaves macOS full screen on an Escape
// the page doesn't cancel, and the native <dialog> close doesn't cancel it.
// Listen in the bubble phase, which lets a descendant that handles Escape
// (a listbox, a menu) cancel it first. An open auto or hint popover, which the
// native close request dismisses first, keeps the key.
export function takeEscape(e: KeyboardEvent): boolean {
	if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return false;
	if (document.querySelector(':is([popover=""], [popover="auto"], [popover="hint"]):popover-open')) return false;
	e.preventDefault();
	return true;
}

// On a native <dialog>, ::backdrop and dialog-box clicks both target <dialog>.

export class DialogBackdropClickTracker {
	#pointerDownOutside = false;

	reset(): void {
		this.#pointerDownOutside = false;
	}

	onPointerDown(dialog: HTMLDialogElement, e: PointerEvent): void {
		this.#pointerDownOutside = e.target === dialog && !dialogPointContains(dialog, e.clientX, e.clientY);
	}

	shouldDismiss(dialog: HTMLDialogElement, e: MouseEvent): boolean {
		const pointerDownOutside = this.#pointerDownOutside;
		this.#pointerDownOutside = false;
		if (e.target !== dialog) return false;
		if (!pointerDownOutside) return false;
		return !dialogPointContains(dialog, e.clientX, e.clientY);
	}
}

export function dialogPointContains(dialog: HTMLDialogElement, clientX: number, clientY: number): boolean {
	const r = dialog.getBoundingClientRect();
	return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

// showModal() makes the page inert but doesn't stop a wheel or touch on the
// backdrop from scrolling it. CSS locks (`html { overflow: hidden }`,
// `body { position: fixed }`) shift the page, and canceling the events reflows
// nothing. Ref-counted, which lets a dialog and a drawer open at once share 1 lock.
let scrollLockCount = 0;

function blockScrollOutsideOverlay(e: WheelEvent | TouchEvent): void {
	const touches = "touches" in e ? e.touches : null;
	// Pinch zoom, which a trackpad sends as a wheel with ctrlKey.
	if (e.ctrlKey || (touches && touches.length > 1)) return;
	// composedPath reaches a dialog in a shadow root and its popovers, which can
	// lie outside its box.
	const path = e.composedPath();
	const dialog = path.find((n) => n instanceof HTMLDialogElement && n.open) as HTMLDialogElement | undefined;
	// The backdrop reports the <dialog> itself as the target.
	const point = touches?.[0] ?? (e as WheelEvent);
	if (dialog && (path[0] !== dialog || dialogPointContains(dialog, point.clientX, point.clientY))) return;
	if (e.cancelable) e.preventDefault();
}

export function lockBodyScroll(): void {
	if (scrollLockCount++ > 0) return;
	window.addEventListener("wheel", blockScrollOutsideOverlay, { passive: false, capture: true });
	window.addEventListener("touchmove", blockScrollOutsideOverlay, { passive: false, capture: true });
}

export function unlockBodyScroll(): void {
	if (scrollLockCount === 0) return;
	if (--scrollLockCount > 0) return;
	window.removeEventListener("wheel", blockScrollOutsideOverlay, { capture: true });
	window.removeEventListener("touchmove", blockScrollOutsideOverlay, { capture: true });
}
