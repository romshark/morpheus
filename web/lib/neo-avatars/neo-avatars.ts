import { observeManagedAttrs, setAttrIfChanged } from "../neo-morph-resilient";
import { clampInt } from "../num";
import { assignChildren, attachSlotRoot } from "../slot-root";

// Avatar children stay in light DOM so server patches can replace the row.
// The host hides an avatar by leaving it out of its slot, which writes
// nothing a morph could strip.

const ATTR_COLLAPSE_AT = "collapse-at";
const ATTR_OVERFLOW_COUNT = "overflow-count";
const OVERFLOW_ATTR = "data-neo-avatars-overflow";
const OVERFLOW_TEMPLATE_SELECTOR = "template[data-neo-avatars-overflow]";
const OVERFLOW_COUNT_SELECTOR = "[data-neo-avatars-overflow-count]";
const OVERFLOW_LABEL_ATTR = "data-neo-avatars-overflow-label";

export class NeoAvatars extends HTMLElement {
	static readonly observedAttributes = [ATTR_COLLAPSE_AT, ATTR_OVERFLOW_COUNT];

	#slot: HTMLSlotElement;
	#hidden = new Set<Node>();
	#resizeObserver: ResizeObserver | null = null;
	#mutationObserver: MutationObserver | null = null;
	#labelObserver: MutationObserver | null = null;
	#items: HTMLElement[] = [];
	#overflow: HTMLElement | null = null;
	#overflowShown = false;
	// The control in the +N element that holds focus.
	#overflowFocus: HTMLElement | null = null;
	#overflowLabel = "";
	#overflowTemplate: HTMLTemplateElement | null = null;
	// The template's HTML, null without one, and the HTML that built the +N element.
	#templateSource: string | null = null;
	#overflowSource: string | null | undefined;
	#adapting = false;
	#adaptFrame = 0;
	#lastPartition: string | null = null;

	constructor() {
		super();
		this.#slot = attachSlotRoot(this);
	}

	connectedCallback() {
		this.#syncLabel();
		this.#labelObserver = observeManagedAttrs(this, ["aria-label"], this.#syncLabel);
		this.#captureChildren();
		this.#adapt();
		this.addEventListener("focusin", this.#onFocusIn);
		this.addEventListener("focusout", this.#onFocusOut);

		this.#resizeObserver = new ResizeObserver(() => this.#scheduleAdapt());
		// Also observe the host, because the parent's border-box can stay constant
		// while the host's flex track reflows (sibling reflow, container query).
		// No feedback loop, because flex-grow sizes the track, not content.
		this.#resizeObserver.observe(this);
		// A content-sized host doesn't grow when free space does, which means
		// its own RO entry won't fire on a widen. Also observe a real ancestor.
		const ancestor = this.#layoutAncestor();
		if (ancestor) this.#resizeObserver.observe(ancestor);

		// #adapt drops the records of its own writes, which leaves only outside
		// changes here. A morph removing the generated "+N" chip is one of them.
		this.#mutationObserver = new MutationObserver(() => {
			this.#captureChildren();
			const focused = this.#overflowFocus;
			this.#reinsertOverflow();
			// New children render at once, before the next paint; the adapt in the
			// next frame then hides the ones that don't fit.
			assignChildren(this, this.#slot, this.#hidden);
			this.#restoreOverflowFocus(focused);
			this.#scheduleAdapt();
		});
		this.#mutationObserver.observe(this, { childList: true });
		if (this.#overflow) this.#observeMark(this.#overflow);
	}

	disconnectedCallback() {
		this.removeEventListener("focusin", this.#onFocusIn);
		this.removeEventListener("focusout", this.#onFocusOut);
		if (this.#adaptFrame) {
			cancelAnimationFrame(this.#adaptFrame);
			this.#adaptFrame = 0;
		}
		this.#resizeObserver?.disconnect();
		this.#resizeObserver = null;
		this.#mutationObserver?.disconnect();
		this.#mutationObserver = null;
		this.#labelObserver?.disconnect();
		this.#labelObserver = null;
	}

	#syncLabel = () => {
		if (!this.hasAttribute("aria-label")) this.setAttribute("aria-label", "Avatars");
	};

	attributeChangedCallback() {
		if (!this.isConnected) return;
		this.#scheduleAdapt();
	}

	// Nearest ancestor with a principal box. display:contents elements
	// produce no box and never fire ResizeObserver. Skip them.
	#layoutAncestor(): HTMLElement | null {
		let el = this.parentElement;
		while (el && getComputedStyle(el).display === "contents") {
			el = el.parentElement;
		}
		return el;
	}

	get #collapseAt(): number {
		return clampInt(this.getAttribute(ATTR_COLLAPSE_AT), 0, Number.MAX_SAFE_INTEGER, 0);
	}

	get #overflowCount(): number {
		return clampInt(this.getAttribute(ATTR_OVERFLOW_COUNT), 0, Number.MAX_SAFE_INTEGER, 0);
	}

	// A morph removes the +N element. Reinserting the same one before the next
	// paint keeps its state, such as an open popover.
	#reinsertOverflow() {
		const overflow = this.#overflow;
		if (!this.#overflowShown || !overflow || overflow.isConnected) return;
		if (this.#overflowSource !== this.#templateSource) return;
		this.insertBefore(overflow, this.#items.find((item) => this.#hidden.has(item)) ?? null);
		this.#mutationObserver?.takeRecords();
	}

	#onFocusIn = (e: FocusEvent) => {
		if (e.target instanceof HTMLElement && this.#overflow?.contains(e.target)) this.#overflowFocus = e.target;
	};

	#onFocusOut = (e: FocusEvent) => {
		const from = e.target as Element;
		if (e.relatedTarget) {
			if (!this.#overflow?.contains(e.relatedTarget as Node)) this.#overflowFocus = null;
			return;
		}
		queueMicrotask(() => {
			// Chrome also fires this for an element that a morph removes.
			if (from.isConnected && !this.#overflow?.contains(document.activeElement)) this.#overflowFocus = null;
		});
	};

	// A reinserted <neo-popover> moves focus to its first control, which is why
	// the caller remembers focused from before.
	#restoreOverflowFocus(focused: HTMLElement | null) {
		const active = document.activeElement;
		if (!focused?.isConnected || active === focused) return;
		if (active && active !== document.body && !this.#overflow?.contains(active)) return;
		focused.focus({ preventScroll: true });
	}

	// A morph can turn a +N link into the link of an avatar, which strips the
	// mark and can leave the child list as it was.
	#observeMark(overflow: HTMLElement) {
		this.#mutationObserver?.observe(overflow, { attributes: true, attributeFilter: [OVERFLOW_ATTR] });
	}

	#captureChildren() {
		this.#overflowTemplate = this.querySelector<HTMLTemplateElement>(`:scope > ${OVERFLOW_TEMPLATE_SELECTOR}`);
		this.#templateSource = this.#overflowTemplate?.innerHTML ?? null;
		// The template carries the mark too.
		const present = this.querySelector<HTMLElement>(`:scope > [${OVERFLOW_ATTR}]:not(template)`);
		// Without the mark, a morph turned the element into an avatar.
		if (present || !this.#overflow?.hasAttribute(OVERFLOW_ATTR)) this.#overflow = present;
		this.#items = Array.from(this.children).filter(
			(child): child is HTMLElement =>
				child instanceof HTMLElement &&
				!child.hasAttribute(OVERFLOW_ATTR) &&
				!child.matches(OVERFLOW_TEMPLATE_SELECTOR),
		);
		for (const node of this.#hidden) {
			if (node.parentNode !== this) this.#hidden.delete(node);
		}
	}

	#ensureOverflow(): HTMLElement {
		if (this.#overflow && this.#overflowSource === this.#templateSource) return this.#overflow;
		this.#overflow?.remove();

		const el = this.#overflowTemplate ? this.#createCustomOverflow() : document.createElement("span");
		el.setAttribute(OVERFLOW_ATTR, "");
		this.#overflowSource = this.#templateSource;
		this.#overflowLabel = "";
		this.#overflow = el;
		this.#observeMark(el);
		return el;
	}

	#createCustomOverflow(): HTMLElement {
		const first = this.#overflowTemplate?.content.firstElementChild;
		if (first instanceof HTMLElement) {
			const el = first.cloneNode(true) as HTMLElement;
			el.setAttribute("data-neo-avatars-overflow-custom", "");
			return el;
		}
		const button = document.createElement("button");
		button.type = "button";
		// Safari's default Tab order skips a <button> without an explicit tabindex.
		button.setAttribute("tabindex", "0");
		button.setAttribute("data-neo-avatars-overflow-custom", "");
		button.append("+", document.createElement("span"));
		button.lastElementChild?.setAttribute("data-neo-avatars-overflow-count", "");
		return button;
	}

	#renderVisible(visible: number) {
		const total = this.#items.length;
		const hidden = Math.max(0, total - visible);
		const overflowTotal = hidden + this.#overflowCount;
		const needsOverflow = overflowTotal > 0;
		this.#overflowShown = needsOverflow;

		for (let i = 0; i < total; i++) {
			if (i >= visible) this.#hidden.add(this.#items[i]);
			else this.#hidden.delete(this.#items[i]);
		}

		if (needsOverflow) {
			const overflow = this.#ensureOverflow();
			this.#updateOverflow(overflow, overflowTotal);
			this.#hidden.delete(overflow);
			if (overflow.parentElement !== this) this.insertBefore(overflow, this.#items[visible] ?? null);
		} else if (this.#overflow) {
			this.#hidden.add(this.#overflow);
		}
		assignChildren(this, this.#slot, this.#hidden);
	}

	// Moving the +N element disconnects its content. #renderVisible leaves it in
	// place, and this moves it 1 time, after the row fits.
	#placeOverflow(visible: number) {
		const overflow = this.#overflow;
		if (!overflow) return;
		if (!this.#overflowShown) {
			overflow.remove();
			this.#hidden.delete(overflow);
			return;
		}
		const anchor = this.#items[visible] ?? null;
		if (overflow.nextElementSibling === anchor) return;
		this.insertBefore(overflow, anchor);
		assignChildren(this, this.#slot, this.#hidden);
	}

	#updateOverflow(overflow: HTMLElement, overflowTotal: number) {
		const label = `${overflowTotal} more ${overflowTotal === 1 ? "avatar" : "avatars"}`;
		overflow.dataset.neoAvatarsOverflowValue = String(overflowTotal);

		const countTargets = [
			...(overflow.matches(OVERFLOW_COUNT_SELECTOR) ? [overflow] : []),
			...Array.from(overflow.querySelectorAll<HTMLElement>(OVERFLOW_COUNT_SELECTOR)),
		];
		if (countTargets.length > 0) {
			for (const target of countTargets) {
				if (target.textContent !== String(overflowTotal)) {
					target.textContent = String(overflowTotal);
				}
			}
		} else if (this.#overflowSource === null && overflow.textContent !== `+${overflowTotal}`) {
			// A custom template owns its content, which means only the
			// generated overflow takes the default "+N" label. Without a count
			// target the total stays readable from
			// [data-neo-avatars-overflow-value] and from the control's
			// aria-label.
			this.#setDefaultOverflowLabel(overflow, overflowTotal);
		}

		const control = findOverflowControl(overflow);
		// An author's own label stays.
		if ((control.getAttribute("aria-label") ?? "") !== this.#overflowLabel) return;
		this.#overflowLabel = label;
		setAttrIfChanged(control, "aria-label", label);
	}

	#setDefaultOverflowLabel(overflow: HTMLElement, overflowTotal: number) {
		let label = overflow.querySelector<HTMLElement>(`:scope > [${OVERFLOW_LABEL_ATTR}]`);
		if (!label) {
			overflow.textContent = "";
			label = document.createElement("span");
			label.setAttribute(OVERFLOW_LABEL_ATTR, "");
			overflow.appendChild(label);
		}
		const text = `+${overflowTotal}`;
		if (label.textContent !== text) label.textContent = text;
	}

	#fits(): boolean {
		// scrollWidth only counts rightward overflow in LTR. A flex-end row
		// (chat header) overflows left and always reports "fits".
		// Zero-size boxes (unassigned children, the <template>) drop out.
		const host = this.getBoundingClientRect();
		if (host.width <= 0) return true;
		let left = Infinity;
		let right = -Infinity;
		for (const child of this.children) {
			if (!(child instanceof HTMLElement)) continue;
			const rect = child.getBoundingClientRect();
			if (rect.width === 0 && rect.height === 0) continue;
			left = Math.min(left, rect.left);
			right = Math.max(right, rect.right);
		}
		if (right < left) return true;
		return right - left <= host.width + 1;
	}

	#scheduleAdapt() {
		if (this.#adaptFrame) return;
		this.#adaptFrame = requestAnimationFrame(() => {
			this.#adaptFrame = 0;
			this.#adapt();
		});
	}

	#adapt() {
		if (this.#adapting) return;
		this.#adapting = true;
		const focused = this.#overflowFocus;
		try {
			const total = this.#items.length;
			const capped = this.#collapseAt > 0 ? Math.min(total, this.#collapseAt) : total;

			let visible = capped;
			this.#renderVisible(visible);
			while (visible > 0 && !this.#fits()) this.#renderVisible(--visible);
			this.#placeOverflow(visible);
		} finally {
			this.#adapting = false;
			this.#mutationObserver?.takeRecords();
		}
		if (this.#overflowShown) this.#restoreOverflowFocus(focused);
		else this.#overflowFocus = null;
		this.#emitChange();
	}

	// adapt() runs on every resize/mutation. Listeners get an event only on
	// a real partition change. Called after `adapting` is cleared so a listener
	// may safely re-enter adapt().
	#emitChange() {
		const shown: string[] = [];
		const hidden: string[] = [];
		for (const item of this.#items) {
			const id = avatarId(item);
			if (id === null) continue;
			(this.#hidden.has(item) ? hidden : shown).push(id);
		}
		const signature = JSON.stringify([shown, hidden]);
		if (signature === this.#lastPartition) return;
		this.#lastPartition = signature;
		this.dispatchEvent(
			new CustomEvent("neo-avatars-change", {
				bubbles: true,
				detail: { shown, hidden },
			}),
		);
	}
}

function findOverflowControl(overflow: HTMLElement): HTMLElement {
	return (
		(overflow.matches("button, a[href], [role='button'], [data-neo-popover-trigger]")
			? overflow
			: overflow.querySelector<HTMLElement>("button, a[href], [role='button'], [data-neo-popover-trigger]")) ?? overflow
	);
}

// Fall back to the wrapper's id (anchor/button wrappers often carry it).
// null means untrackable and omitted from the change event.
function avatarId(item: HTMLElement): string | null {
	const avatar = item.matches("neo-avatar") ? item : item.querySelector("neo-avatar");
	return avatar?.id || item.id || null;
}

if (!customElements.get("neo-avatars")) {
	customElements.define("neo-avatars", NeoAvatars);
}
