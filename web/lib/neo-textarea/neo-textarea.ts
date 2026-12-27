// The native <textarea> lives in the component's shadow root so the author's
// light DOM stays empty and a fat morph can re-render the host without
// disturbing the field's focus, caret, or value. The host owns the box
// (border, background, resize handle); the field fills it.

import { boolAttr } from "../command";
import { type FieldName, NAME_AND_DESCRIPTION_ATTRS, nativeFieldName } from "../field-name";
import { mirrorValidity } from "../field-validity";
import { fieldState, restoredValue } from "../form-state";
import { attachHostStyle, type HostStyle } from "../host-style";
import { setState } from "../internal-state";

// Standard <textarea> attributes mirrored verbatim to the inner field.
// `name` is intentionally absent because the host is the form-associated
// element and submits via internals.setFormValue; a name on the inner field
// too would submit the value 2 times under the same key.
// Native boolean attributes use the command contract; copying
// disabled="false" verbatim would still disable the field.
const BOOL_PASSTHROUGH_ATTRS = ["disabled", "readonly", "required", "autofocus"];

const PASSTHROUGH_ATTRS = [
	"placeholder",
	"rows",
	"cols",
	"wrap",
	"maxlength",
	"minlength",
	"readonly",
	"disabled",
	"required",
	"autocomplete",
	"autofocus",
	"spellcheck",
	"autocapitalize",
	"inputmode",
];

const TEMPLATE = document.createElement("template");
// Shadow CSS notes, kept out of the template string so the minifier drops
// them from the bundle. Anchored by selector:
// - :host overflow:hidden: clip the field to the rounded corner and make the
//   host resizable.
// - :host([rows]): author rows takes precedence over the min-height floor,
//   and rows="1" is 1 row.
// - :host(:focus-within): focus ring on the host; :focus-within matches when
//   the shadow field is focused, which makes JS focus mirroring unnecessary.
// - :host([auto-resize-width]) textarea: auto-resize-width implies no wrapping
//   so scrollWidth is the longest line.
// - :host(:state(resizable)) textarea: clip the field out of the host's
//   resizer corner (bottom-end). WebKit starts a resize drag only when the
//   hit node is in the resizer's own layer, and the field has a layer of its
//   own. The resizer reaches 17px (Chromium) and 18px (WebKit) in from the
//   border edge; the 20px cut covers both.
TEMPLATE.innerHTML = `
<style>
  :host {
    display: inline-flex;
    box-sizing: border-box;
    min-width: var(--neo-textarea-min-width, 16rem);
    min-height: var(--neo-textarea-min-height, 4rem);
    background: var(--neo-textarea-bg);
    color: var(--neo-textarea-color);
    border: var(--neo-textarea-border-width, 1px) solid var(--neo-textarea-border-color);
    border-radius: var(--neo-textarea-radius);
    overflow: hidden;
    transition: border-color var(--neo-duration-hover, calc(120ms * var(--neo-duration-scale, 1))) var(--neo-easing, ease);
  }
  :host([hidden]) { display: none; }
  :host([rows]) { min-height: 0; }
  :host(:focus-within) {
    outline: var(--neo-focus-ring-width) solid var(--neo-textarea-focus-ring);
    outline-offset: 0;
    border-color: var(--neo-focus-border);
  }
  :host([disabled]:not([disabled="false"])) {
    cursor: not-allowed;
    opacity: 0.55;
    background-image: var(--neo-disabled-overlay);
  }
  textarea {
    font: inherit;
    flex: 1 1 auto;
    width: 100%;
    box-sizing: border-box;
    background: transparent;
    color: inherit;
    border: 0;
    padding: var(--neo-textarea-padding);
    resize: none;
    outline: none;
  }
  textarea::placeholder {
    color: var(--muted);
    opacity: 1;
  }
  textarea:disabled {
    cursor: not-allowed;
  }
  :host([auto-resize-width]:not([auto-resize-width="false"])) textarea {
    white-space: pre;
  }
  :host(:state(resizable)) textarea {
    clip-path: polygon(0 0, 100% 0, 100% calc(100% - 20px), calc(100% - 20px) calc(100% - 20px), calc(100% - 20px) 100%, 0 100%);
  }
  :host(:state(resizable):dir(rtl)) textarea {
    clip-path: polygon(0 0, 100% 0, 100% 100%, 20px 100%, 20px calc(100% - 20px), 0 calc(100% - 20px));
  }
</style>
<textarea></textarea>
`;

export class NeoTextarea extends HTMLElement {
	static readonly formAssociated = true;

	static readonly observedAttributes = [
		"value",
		"auto-resize-width",
		"auto-resize-height",
		"scale-horizontal",
		"scale-vertical",
		...PASSTHROUGH_ATTRS,
		...NAME_AND_DESCRIPTION_ATTRS,
	];

	#internals: ElementInternals;
	#textarea!: HTMLTextAreaElement;
	#hostStyle: HostStyle;
	#fieldName: FieldName;
	#resizeObserver: ResizeObserver | null = null;
	#ready = false;
	// Disabled by a containing <fieldset> or the platform's reading of the
	// host's own `disabled`.
	#formDisabled = false;

	constructor() {
		super();
		this.#internals = this.attachInternals();
		const root = this.attachShadow({ mode: "open" });
		root.appendChild(TEMPLATE.content.cloneNode(true));
		this.#textarea = root.querySelector("textarea")!;
		this.#hostStyle = attachHostStyle(root);
		this.#fieldName = nativeFieldName(this, this.#internals, this.#textarea);
	}

	get value(): string {
		return this.#textarea.value;
	}

	set value(v: string) {
		this.#textarea.value = v;
		this.#syncFormValue();
		this.#autoResize();
	}

	get validity(): ValidityState {
		return this.#internals.validity;
	}

	checkValidity(): boolean {
		return this.#internals.checkValidity();
	}

	reportValidity(): boolean {
		return this.#internals.reportValidity();
	}

	override focus(opts?: FocusOptions) {
		this.#textarea.focus(opts);
	}

	override blur() {
		this.#textarea.blur();
	}

	connectedCallback() {
		if (this.#ready) return;
		this.#ready = true;
		this.#textarea.addEventListener("input", this.#onInput);
		// Container resize can change percentage-based caps.
		this.#resizeObserver = new ResizeObserver(this.#autoResize);
		this.#resizeObserver.observe(this);
		this.#syncPassthrough();
		this.#fieldName.queue();
		this.#syncFormValue();
		this.#syncAll();
	}

	disconnectedCallback() {
		this.#ready = false;
		this.#fieldName.disconnect();
		this.#textarea.removeEventListener("input", this.#onInput);
		this.#resizeObserver?.disconnect();
		this.#resizeObserver = null;
	}

	attributeChangedCallback(name: string, _old: string | null, value: string | null) {
		if (name === "value") {
			// An absent attribute is no command. A fat morph that omits
			// `value` leaves the current value untouched, like the `open`
			// command contract. An explicit value="" still clears.
			// Skip while the field is focused so a write never stomps live typing.
			// Applied before connect too. A connect that applied it instead would
			// replace a value set by script, or the text of a moved element.
			if (value !== null && this.shadowRoot!.activeElement !== this.#textarea) this.value = value;
			return;
		}
		if (!this.#ready) return;
		if (NAME_AND_DESCRIPTION_ATTRS.includes(name)) {
			this.#fieldName.queue();
			return;
		}
		if (PASSTHROUGH_ATTRS.includes(name)) {
			this.#syncOnePassthrough(name);
			this.#syncFormValue();
			// rows / cols / wrap change the field's intrinsic size.
			this.#syncAll();
			return;
		}
		this.#syncAll();
	}

	formDisabledCallback(disabled: boolean) {
		this.#formDisabled = disabled;
		this.#syncOnePassthrough("disabled");
		mirrorValidity(this.#internals, this.#textarea);
	}

	formResetCallback() {
		this.value = this.getAttribute("value") ?? "";
	}

	formStateRestoreCallback(state: unknown) {
		const value = restoredValue(this, state);
		if (typeof value === "string") this.value = value;
		else this.#syncFormValue();
	}

	#onInput = () => {
		this.#syncFormValue();
		this.#autoResize();
	};

	#syncFormValue() {
		this.#internals.setFormValue(this.value, fieldState(this, this.value));
		mirrorValidity(this.#internals, this.#textarea);
	}

	#syncPassthrough() {
		for (const a of PASSTHROUGH_ATTRS) this.#syncOnePassthrough(a);
	}

	#isDisabled(): boolean {
		return boolAttr(this, "disabled", false) || this.#formDisabled;
	}

	#syncOnePassthrough(attr: string) {
		if (BOOL_PASSTHROUGH_ATTRS.includes(attr)) {
			const on = attr === "disabled" ? this.#isDisabled() : boolAttr(this, attr, false);
			if (on) this.#textarea.setAttribute(attr, "");
			else this.#textarea.removeAttribute(attr);
			return;
		}
		const v = this.getAttribute(attr);
		if (v === null) this.#textarea.removeAttribute(attr);
		else this.#textarea.setAttribute(attr, v);
	}

	#syncAll() {
		this.#applyCaps();
		this.#applyWrap();
		this.#applyOverflow();
		this.#applyResize();
		this.#autoResize();
	}

	#applyCaps() {
		// Caps live on the host (the resizable box); the field fills it.
		this.#setHostProp("max-height", this.getAttribute("auto-resize-height"));
		this.#setHostProp("max-width", this.getAttribute("auto-resize-width"));
	}

	#applyWrap() {
		if (boolAttr(this, "auto-resize-width", false)) this.#textarea.setAttribute("wrap", "off");
		else this.#syncOnePassthrough("wrap");
	}

	#applyOverflow() {
		// Unlimited auto-grow -> hide the field's scrollbar (always fits).
		// Capped -> let it scroll once the cap is hit.
		const hAuto = boolAttr(this, "auto-resize-height", false);
		const hCap = !!this.getAttribute("auto-resize-height");
		this.#textarea.style.overflowY = hAuto && !hCap ? "hidden" : "";
		const wAuto = boolAttr(this, "auto-resize-width", false);
		const wCap = !!this.getAttribute("auto-resize-width");
		this.#textarea.style.overflowX = wAuto && !wCap ? "hidden" : "";
	}

	#applyResize() {
		// Resize handle on the host, where the browser writes the dragged size
		// into the host's style attribute (observable, persistable).
		// auto-resize takes precedence.
		const canH = boolAttr(this, "scale-horizontal", false) && !boolAttr(this, "auto-resize-width", false);
		const canV = boolAttr(this, "scale-vertical", false) && !boolAttr(this, "auto-resize-height", false);
		this.#hostStyle.setProperty("resize", canH && canV ? "both" : canH ? "horizontal" : canV ? "vertical" : "none");
		setState(this.#internals, "resizable", canH || canV);
	}

	#autoResize = () => {
		if (!this.#ready) return;
		const ta = this.#textarea;
		if (boolAttr(this, "auto-resize-width", false)) {
			// Reset to auto so scrollWidth reflects natural content width, not
			// the previously-grown value. Gate on value because with wrap="off"
			// a long placeholder also widens scrollWidth. An empty field stays put.
			this.#hostStyle.setProperty("width", "auto", "important");
			if (ta.value.length > 0)
				this.#hostStyle.setProperty("width", `${ta.scrollWidth + this.#frameX()}px`, "important");
		} else {
			this.#hostStyle.removeProperty("width");
		}
		if (boolAttr(this, "auto-resize-height", false)) {
			// scrollHeight covers the field and its padding. The host is
			// border-box: add its border and padding, or the field scrolls.
			this.#hostStyle.setProperty("height", "auto", "important");
			this.#hostStyle.setProperty("height", `${ta.scrollHeight + this.#frameY()}px`, "important");
		} else {
			this.#hostStyle.removeProperty("height");
		}
	};

	// An empty cap attribute (`auto-resize-height` alone) means no cap.
	#setHostProp(name: string, value: string | null): void {
		if (value) this.#hostStyle.setProperty(name, value);
		else this.#hostStyle.removeProperty(name);
	}

	#frameX(): number {
		const cs = getComputedStyle(this);
		return (
			parseFloat(cs.borderLeftWidth) +
			parseFloat(cs.borderRightWidth) +
			parseFloat(cs.paddingLeft) +
			parseFloat(cs.paddingRight)
		);
	}

	#frameY(): number {
		const cs = getComputedStyle(this);
		return (
			parseFloat(cs.borderTopWidth) +
			parseFloat(cs.borderBottomWidth) +
			parseFloat(cs.paddingTop) +
			parseFloat(cs.paddingBottom)
		);
	}
}

if (!customElements.get("neo-textarea")) {
	customElements.define("neo-textarea", NeoTextarea);
}
