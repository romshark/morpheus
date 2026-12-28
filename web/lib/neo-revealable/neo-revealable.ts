// On hydration the children are wrapped in a [data-neo-revealable-content]
// div and a [data-neo-revealable-canvas] overlay sibling is appended.
// While concealed the content wrapper is inert plus aria-hidden so the
// secret never leaks to AT, and it re-conceals when a patch changes the content,
// which keeps a morph from flashing a new secret.

import { boolCommand } from "../command";
import { setState } from "../internal-state";
import { observeManagedAttrs, setAttrIfChanged } from "../neo-morph-resilient";

const CANVAS_ATTR = "data-neo-revealable-canvas";
const CONTENT_ATTR = "data-neo-revealable-content";
const HOST_ARIA = ["role", "tabindex", "aria-expanded", "aria-label"];
const HIDDEN_LABEL = "Spoiler, hidden content";

// Attributes that components write on their own markup. A morph strips them, and
// they come back without a change of the content.
const MANAGED_ATTR = /^(?:aria-|data-neo-|(?:role|tabindex|open)$)/;

interface Particle {
	x: number;
	y: number;
	r: number;
	alpha: number;
	phase: number;
	speed: number;
}

// Differs when a patch changes what the content shows. An unknown attribute
// counts, because a needless conceal is safer than a flashed secret.
function fingerprint(content: Element): string {
	const parts = [content.textContent?.replace(/\s+/g, " ").trim()];
	for (const el of content.querySelectorAll("*")) {
		const attrs = Array.from(el.attributes, (a) => [a.name, a.value]).filter(([name]) => !MANAGED_ATTR.test(name));
		parts.push(JSON.stringify([el.localName, attrs.sort(([a], [b]) => (a < b ? -1 : 1))]));
	}
	return parts.join("\n");
}

function prefersReducedMotion(): boolean {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-pref-reduced-motion")
	);
}

export class NeoRevealable extends HTMLElement {
	static readonly observedAttributes = ["open", "rehide-after", "variant", "density", "blur-content"];

	#canvas: HTMLCanvasElement | null = null;
	#ctx: CanvasRenderingContext2D | null = null;
	#content: HTMLElement | null = null;
	#particles: Particle[] = [];
	#raf = 0;
	#rehideTimer: ReturnType<typeof setTimeout> | null = null;
	#resizeObserver: ResizeObserver | null = null;
	#mutationObserver: MutationObserver | null = null;
	#ariaObserver: MutationObserver | null = null;
	// Set while the component edits its own light DOM so that the content
	// MutationObserver doesn't treat the canvas/wrapper it injects as an
	// external content patch.
	#internalMutation = false;
	// Gates for the rehide-after timer. Either being true pauses it
	// (clears any pending callback); the timer (re)starts only when both fall false.
	#hovered = false;
	#focused = false;
	#width = 0;
	#height = 0;
	#ready = false;
	// Open intent; `open` reflects it (see command). Survives a morph that
	// strips the attribute so a fat morph omitting `open` can't re-conceal a
	// reveal the user just made.
	#openIntent = false;
	// The fingerprint of the revealed content.
	#shown = "";
	#reflectingOpen = false;
	// The revealed host left the tab order and returns to it when concealed.
	#untabbed = false;
	#internals = this.attachInternals();
	// The variant measured on first connect, used while `variant` is absent.
	#inferredVariant: "inline" | "media" | null = null;

	connectedCallback() {
		this.#inferredVariant ??= this.#inferVariant();
		this.#syncVariantState();

		// Explicit open / open="false" commands intent; absent keeps it.
		const cmd = boolCommand(this, "open");
		if (cmd !== null) this.#openIntent = cmd;
		this.#sync();
		this.#shown = this.open ? fingerprint(this.#content!) : "";
		this.#reflectOpen();
		this.#syncAria();

		if (!this.#ready) {
			this.addEventListener("click", this.#onClick);
			this.addEventListener("keydown", this.#onKeyDown);
			this.addEventListener("mouseenter", this.#onMouseEnter);
			this.addEventListener("mouseleave", this.#onMouseLeave);
			this.addEventListener("focusin", this.#onFocusIn);
			this.addEventListener("focusout", this.#onFocusOut);
			this.#resizeObserver = new ResizeObserver(() => this.#resetParticles());
			this.#resizeObserver.observe(this);
			this.#mutationObserver = new MutationObserver((records) => this.#onMutations(records));
			this.#mutationObserver.observe(this, {
				childList: true,
				characterData: true,
				subtree: true,
			});
			this.#ariaObserver = observeManagedAttrs(this, HOST_ARIA, () => this.#syncAria());
			this.#ready = true;
		}

		// Re-init engagement state in case we reconnected mid-interaction
		// (no enter/focusin events fire on reconnect).
		this.#hovered = this.matches(":hover");
		this.#focused = this.contains(document.activeElement);

		this.#resetParticles();
		if (!this.open) this.#startAnimation();
		else this.#maybeStartRehideTimer();
	}

	disconnectedCallback() {
		this.removeEventListener("click", this.#onClick);
		this.removeEventListener("keydown", this.#onKeyDown);
		this.removeEventListener("mouseenter", this.#onMouseEnter);
		this.removeEventListener("mouseleave", this.#onMouseLeave);
		this.removeEventListener("focusin", this.#onFocusIn);
		this.removeEventListener("focusout", this.#onFocusOut);
		this.#stopAnimation();
		this.#clearRehideTimer();
		this.#resizeObserver?.disconnect();
		this.#mutationObserver?.disconnect();
		this.#ariaObserver?.disconnect();
		this.#resizeObserver = null;
		this.#mutationObserver = null;
		this.#ariaObserver = null;
		this.#content = null;
		this.#canvas = null;
		this.#ctx = null;
		this.#ready = false;
	}

	attributeChangedCallback(name: string) {
		if (!this.#ready) return;

		if (name === "open") {
			if (this.#reflectingOpen) return;
			const cmd = boolCommand(this, "open");
			// Absent: keep current state; re-assert the attribute for the CSS.
			if (cmd === null) {
				this.#reflectOpen();
				return;
			}
			this.#applyOpen(cmd);
			return;
		}
		this.#syncAria();
		if (name === "variant") this.#syncVariantState();
		if (name === "density" || name === "variant") {
			this.#resetParticles();
		}
	}

	get open(): boolean {
		return this.#openIntent;
	}

	set open(value: boolean) {
		this.#applyOpen(!!value);
	}

	// Single path for programmatic and command changes. Updates intent,
	// reflects, and runs the reveal/conceal side effects on a real change.
	#applyOpen(next: boolean): void {
		const changed = next !== this.#openIntent;
		this.#openIntent = next;
		this.#reflectOpen();
		this.#syncAria();
		if (!this.#ready || !changed) return;
		if (next) {
			this.#shown = fingerprint(this.#content!);
			this.#stopAnimation();
			this.#maybeStartRehideTimer();
		} else {
			this.#clearRehideTimer();
			this.#resetParticles();
			this.#startAnimation();
		}
		// Inline 2-state disclosure fires 1 toggle event; `open` in the
		// detail carries the new state (per DESIGN Events).
		this.dispatchEvent(
			new CustomEvent("neo-revealable-toggle", {
				bubbles: true,
				composed: true,
				detail: { open: next },
			}),
		);
	}

	// State -> attribute, guarded so it isn't read back as a command.
	#reflectOpen(): void {
		this.#reflectingOpen = true;
		try {
			if (this.#openIntent) {
				if (this.getAttribute("open") !== "") this.setAttribute("open", "");
			} else if (this.hasAttribute("open")) {
				this.removeAttribute("open");
			}
		} finally {
			this.#reflectingOpen = false;
		}
	}

	get #rehideAfter(): number {
		const n = Number(this.getAttribute("rehide-after"));
		return Number.isFinite(n) ? Math.max(0, n) : 0;
	}

	get #density(): number {
		const n = Number(this.getAttribute("density"));
		if (!Number.isFinite(n) || n === 0) return 1;
		return Math.max(0.3, Math.min(n, 3));
	}

	reveal(): void {
		this.open = true;
	}

	conceal(): void {
		this.open = false;
	}

	toggle(): void {
		this.open = !this.open;
	}

	#onClick = (e: MouseEvent) => {
		// Content is live once revealed; let clicks pass through
		// (text selection, links). The hover/focus gate keeps the timer paused.
		if (this.open) return;
		e.preventDefault();
		window.getSelection()?.removeAllRanges();
		this.reveal();
	};

	#onKeyDown = (e: KeyboardEvent) => {
		// Like click, never re-conceal from a keystroke;
		// let it through to whatever has focus inside the content.
		if (this.open) return;
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault();
		window.getSelection()?.removeAllRanges();
		this.reveal();
	};

	// Hover and focus gate the rehide-after timer. Either one live pauses it;
	// both gone restarts it. mouseenter/mouseleave fire on
	// the host (crossing into / out of its bounding box, ignoring children);
	// focusin/focusout bubble from descendants.
	#onMouseEnter = () => {
		this.#hovered = true;
		this.#clearRehideTimer();
	};

	#onMouseLeave = () => {
		this.#hovered = false;
		this.#maybeStartRehideTimer();
	};

	#onFocusIn = () => {
		this.#focused = true;
		this.#clearRehideTimer();
	};

	#onFocusOut = (e: FocusEvent) => {
		// relatedTarget is the next focus owner. Focus moving to a
		// descendant (e.g. tabbing from host into a link inside content)
		// keeps focus "inside" us and must keep the timer paused.
		const next = e.relatedTarget as Node | null;
		if (next && this.contains(next)) return;
		this.#focused = false;
		this.#maybeStartRehideTimer();
	};

	// Firefox and WebKit fire no focusout when a morph removes the focused element.
	#recheckFocus(): void {
		if (!this.#focused || this.contains(document.activeElement)) return;
		this.#focused = false;
		this.#maybeStartRehideTimer();
	}

	#maybeStartRehideTimer(): void {
		if (!this.open || this.#hovered || this.#focused) return;
		this.#startRehideTimer();
	}

	// Wraps loose author children in [data-neo-revealable-content] and
	// keeps exactly 1 [data-neo-revealable-canvas] overlay. Idempotent and
	// safe to call after any morph that stripped/duplicated either.
	#sync(): void {
		this.#internalMutation = true;
		try {
			let content = this.querySelector<HTMLElement>(`:scope > [${CONTENT_ATTR}]`);
			if (!content) {
				content = document.createElement("div");
				content.setAttribute(CONTENT_ATTR, "");
				for (const node of Array.from(this.childNodes)) {
					if (node instanceof Element && (node.hasAttribute(CANVAS_ATTR) || node.hasAttribute(CONTENT_ATTR))) {
						continue;
					}
					content.appendChild(node);
				}
				this.insertBefore(content, this.firstChild);
			} else {
				// Fold any post-morph loose children back into the wrapper.
				for (const node of Array.from(this.childNodes)) {
					if (node === content) continue;
					if (node instanceof Element && (node.hasAttribute(CANVAS_ATTR) || node.hasAttribute(CONTENT_ATTR))) {
						continue;
					}
					content.appendChild(node);
				}
			}
			this.#content = content;

			const canvases = this.querySelectorAll<HTMLCanvasElement>(`:scope > [${CANVAS_ATTR}]`);
			for (let i = 1; i < canvases.length; i++) canvases[i].remove();
			let canvas = canvases[0] ?? null;
			if (!canvas) {
				canvas = document.createElement("canvas");
				canvas.setAttribute(CANVAS_ATTR, "");
				canvas.setAttribute("aria-hidden", "true");
				this.appendChild(canvas);
			} else if (canvas !== this.lastElementChild) {
				this.appendChild(canvas);
			}
			this.#canvas = canvas;
			this.#ctx = canvas.getContext("2d", { alpha: true });
		} finally {
			this.#internalMutation = false;
			this.#mutationObserver?.takeRecords();
		}
	}

	#onMutations(records: MutationRecord[]): void {
		if (this.#internalMutation) return;
		const external = records.some((m) => {
			const t = m.target as Node;
			if (t === this.#canvas || this.#canvas?.contains(t)) return false;
			for (const n of m.addedNodes) {
				if (n instanceof Element && n.hasAttribute(CANVAS_ATTR)) return false;
			}
			return true;
		});
		if (!external) return;
		this.#sync();
		this.#syncAria();
		if (this.open) {
			// A morph with unchanged markup also gets here, because it removes the wrapper.
			if (fingerprint(this.#content!) !== this.#shown) this.conceal();
			else this.#recheckFocus();
		} else {
			this.#resetParticles();
			this.#startAnimation();
		}
	}

	// The host is a button only while concealed. Revealed, it has no action, and
	// the role and name would hide the content from a screen reader.
	#syncAria(): void {
		if (this.open) {
			if (this.getAttribute("aria-label") === HIDDEN_LABEL) this.removeAttribute("aria-label");
			this.removeAttribute("aria-expanded");
			// An author's name needs a role that allows one.
			this.#setRole(this.#named() ? "group" : null);
		} else {
			if (!this.#named()) this.setAttribute("aria-label", HIDDEN_LABEL);
			setAttrIfChanged(this, "aria-expanded", "false");
			this.#setRole("button");
		}
		this.#syncTabindex();
		if (!this.#content) return;
		// Keep the secret out of the a11y tree (and focus order) until
		// revealed. A transparent colour alone still reads aloud.
		if (this.open) {
			this.#content.removeAttribute("inert");
			this.#content.removeAttribute("aria-hidden");
		} else {
			this.#content.setAttribute("inert", "");
			this.#content.setAttribute("aria-hidden", "true");
		}
	}

	#named(): boolean {
		return this.hasAttribute("aria-label") || this.hasAttribute("aria-labelledby");
	}

	#setRole(role: "button" | "group" | null): void {
		const cur = this.getAttribute("role");
		if (cur !== null && cur !== "button" && cur !== "group") return;
		if (role === null) this.removeAttribute("role");
		else setAttrIfChanged(this, "role", role);
	}

	// -1 instead of no tabindex, because removing it blurs the host that was
	// just activated by key.
	#syncTabindex(): void {
		const cur = this.getAttribute("tabindex");
		if (this.open) {
			if (cur !== null && cur !== "0") return;
			this.#untabbed = true;
			this.setAttribute("tabindex", "-1");
		} else {
			if (cur === null || (this.#untabbed && cur === "-1")) this.setAttribute("tabindex", "0");
			this.#untabbed = false;
		}
	}

	#inferVariant(): "inline" | "media" {
		return this.getBoundingClientRect().height > 80 ? "media" : "inline";
	}

	#startRehideTimer(): void {
		this.#clearRehideTimer();
		const delay = this.#rehideAfter;
		if (delay <= 0) return;
		this.#rehideTimer = setTimeout(() => this.conceal(), delay);
	}

	#clearRehideTimer(): void {
		if (this.#rehideTimer === null) return;
		clearTimeout(this.#rehideTimer);
		this.#rehideTimer = null;
	}

	#startAnimation(): void {
		if (this.open || this.#raf) return;
		if (prefersReducedMotion()) {
			this.#draw(0);
			return;
		}
		const tick = (t: number) => {
			this.#draw(t);
			this.#raf = requestAnimationFrame(tick);
		};
		this.#raf = requestAnimationFrame(tick);
	}

	#stopAnimation(): void {
		if (!this.#raf) return;
		cancelAnimationFrame(this.#raf);
		this.#raf = 0;
	}

	#resetParticles(): void {
		if (!this.#canvas || !this.#ctx) return;
		const rect = this.getBoundingClientRect();
		if (!rect.width || !rect.height) return;

		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		this.#width = rect.width;
		this.#height = rect.height;
		// Pin the CSS box to the exact px and the bitmap to that * dpr.
		// The canvas is a replaced element stretched by width/height:100%;
		// without an explicit style size the browser resamples a rounded
		// bitmap onto a fractional box, smearing the bottom/right edge
		// into stray lines (visible because inline grain is near-black).
		this.#canvas.style.width = `${rect.width}px`;
		this.#canvas.style.height = `${rect.height}px`;
		this.#canvas.width = Math.round(rect.width * dpr);
		this.#canvas.height = Math.round(rect.height * dpr);
		this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

		const media = this.#variant() === "media";
		const area = rect.width * rect.height;
		const maxCount = media ? 3500 : 420;
		// Clamp the area-derived baseline to the ceiling before applying density,
		// then density scales it within [24, maxCount].
		// Applying density first lets a large area absorb a low density.
		// A 400x50px inline run at density 0.5 gives 500, still clamped to 420.
		const base = Math.min(area * (media ? 0.007 : 0.05), maxCount);
		const count = Math.max(24, Math.min(Math.round(base * this.#density), maxCount));

		const particles: Particle[] = [];
		for (let i = 0; i < count; i++) {
			particles.push({
				x: Math.random() * rect.width,
				y: Math.random() * rect.height,
				r: media ? 0.45 + Math.random() * 0.8 : 0.55 + Math.random() * 0.6,
				alpha: (media ? 0.35 : 0.45) + Math.random() * 0.5,
				phase: Math.random() * Math.PI * 2,
				speed: 0.001 + Math.random() * 0.003,
			});
		}
		this.#particles = particles;
		this.#draw(0);
	}

	#variant(): string {
		return this.getAttribute("variant") || (this.#inferredVariant ?? "inline");
	}

	// CSS keys on :state(inline) and :state(media), which hold the inferred
	// variant while the server renders no `variant`.
	#syncVariantState(): void {
		const media = this.#variant() === "media";
		setState(this.#internals, "media", media);
		setState(this.#internals, "inline", !media);
	}

	#draw(time: number): void {
		const ctx = this.#ctx;
		if (!ctx || this.open) return;
		const w = this.#width;
		const h = this.#height;
		ctx.clearRect(0, 0, w, h);

		// Grain only. The veil is a CSS ::after rendered identically
		// before and after upgrade. The canvas only layers animated
		// particles on top of it (no hydration flash).
		const cs = getComputedStyle(this);
		const color = cs.getPropertyValue("--neo-revealable-particle-color").trim() || "currentColor";
		ctx.fillStyle = color === "currentColor" ? cs.color : color;

		for (const p of this.#particles) {
			const dx = Math.sin(time * p.speed + p.phase) * 2.8;
			const dy = Math.cos(time * p.speed * 0.8 + p.phase) * 2.8;
			const flicker = 0.55 + Math.sin(time * p.speed * 6 + p.phase) * 0.45;
			ctx.globalAlpha = Math.max(0.05, p.alpha * flicker);
			ctx.beginPath();
			ctx.arc(p.x + dx, p.y + dy, p.r, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;
	}
}

if (!customElements.get("neo-revealable")) {
	customElements.define("neo-revealable", NeoRevealable);
}
