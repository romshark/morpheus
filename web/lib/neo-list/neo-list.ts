import { boolAttr, boolCommand } from "../command";
import { NavEngine } from "../nav-engine";
import { setAttrIfChanged } from "../neo-morph-resilient";
import { joinValues, parseValues } from "../value-list";

const ITEM = "data-neo-list-item";

// A click or key on one of these inside an item goes to the control, not the item.
// [tabindex] covers custom controls such as <neo-button>.
const CONTROL =
	'a[href], button, input, select, textarea, label, summary, [tabindex], [contenteditable]:not([contenteditable="false" i]), [role="button"], [role="link"], [role="checkbox"], [role="switch"]';

// The elements that own rows. A row's own role="table" ancestor is matched
// too, which lets the warning name it rather than make the host a grid.
const TABLE = 'table, [role="table"], [role="grid"], [role="treegrid"]';

const warnedNoKey = new WeakSet<Element>();
const warnedTableRole = new WeakSet<Element>();

function itemKey(el: Element): string {
	return el.getAttribute(ITEM) ?? "";
}

function isRow(el: Element): boolean {
	const role = el.getAttribute("role");
	return role === "row" || (role === null && el.localName === "tr");
}

// `disabled="false"` re-enables an item whose aria-disabled #sync wrote.
function itemDisabled(el: Element): boolean {
	return boolCommand(el, "disabled") ?? el.getAttribute("aria-disabled") === "true";
}

export class NeoList extends HTMLElement {
	static readonly observedAttributes = ["value", "multiple", "selectable", "disabled", "orientation"];

	#engine: NavEngine;
	#observer: MutationObserver | null = null;
	#connected = false;
	#applyingValue = false;
	// Selected item keys, in selection order. A morph that strips `value`
	// keeps them, and keys without an item stay, such as rows of another page.
	#values: string[] = [];
	// Key of the last toggled item, where a range selection starts.
	#anchor = "";
	#warnedSingle = false;
	#warnedMixed = false;

	constructor() {
		super();
		this.#engine = new NavEngine({
			host: this,
			getItems: () => (this.#disabled ? [] : this.#items().filter((el) => !itemDisabled(el))),
			// The listbox pattern's Shift+Arrow moves focus and toggles the item.
			onMove: (item, _index, e) => {
				if (e?.shiftKey && e.key.startsWith("Arrow") && this.#multiple && this.#selectable) this.#toggle(item);
			},
			typeaheadEnabled: () => false,
			defaultOrientation: "vertical",
			itemKey,
		});
	}

	connectedCallback() {
		if (this.#connected) {
			this.#sync();
			return;
		}
		this.#connected = true;
		this.#values = this.#normalize(parseValues(this.getAttribute("value")));
		this.addEventListener("mousedown", this.#onMouseDown);
		this.addEventListener("click", this.#onClick);
		this.addEventListener("keydown", this.#onKeyDown);
		this.#engine.attach();
		// Items can arrive after connect and a morph strips the role, ARIA and
		// roving tabindex it doesn't render. #sync writes only changed values,
		// which lets the observer settle.
		this.#observer = new MutationObserver(() => this.#sync());
		this.#observer.observe(this, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: [
				ITEM,
				"disabled",
				"role",
				"tabindex",
				"aria-selected",
				"aria-disabled",
				"aria-multiselectable",
				"aria-orientation",
			],
		});
		this.#reflect();
		this.#sync();
	}

	disconnectedCallback() {
		// A move within the document disconnects and reconnects in 1 task.
		queueMicrotask(() => {
			if (this.isConnected) return;
			this.removeEventListener("mousedown", this.#onMouseDown);
			this.removeEventListener("click", this.#onClick);
			this.removeEventListener("keydown", this.#onKeyDown);
			this.#engine.detach();
			this.#observer?.disconnect();
			this.#observer = null;
			this.#connected = false;
		});
	}

	attributeChangedCallback(name: string, _old: string | null, next: string | null) {
		if (!this.#connected) return;
		if (name === "value") {
			if (this.#applyingValue) return;
			// Absent is no command: re-reflect the kept selection.
			if (next !== null) {
				this.#values = this.#normalize(parseValues(next));
				this.#dropTabStop();
			}
			this.#reflect();
		} else if (name === "multiple") {
			this.#values = this.#normalize(this.#values);
			this.#reflect();
		}
		this.#sync();
	}

	get value(): string {
		return joinValues(this.#values, "neo-list");
	}

	set value(v: string) {
		this.#values = this.#normalize(parseValues(v));
		this.#dropTabStop();
		this.#reflect();
		this.#sync();
	}

	get values(): string[] {
		return [...this.#values];
	}

	get #multiple(): boolean {
		return boolAttr(this, "multiple", false);
	}

	get #selectable(): boolean {
		return boolAttr(this, "selectable", true);
	}

	get #disabled(): boolean {
		return boolAttr(this, "disabled", false);
	}

	// Marked items at any depth, except those of a nested <neo-list>.
	// Queried live, because a morph can replace any of them.
	#items(): HTMLElement[] {
		return Array.from(this.querySelectorAll<HTMLElement>(`[${ITEM}]`)).filter((el) => el.closest("neo-list") === this);
	}

	#normalize(values: string[]): string[] {
		const unique = [...new Set(values)];
		if (unique.length <= 1 || this.#multiple) return unique;
		if (!this.#warnedSingle) {
			this.#warnedSingle = true;
			console.warn(`<neo-list> value lists ${unique.length} items without \`multiple\`; keeping "${unique[0]}".`);
		}
		return unique.slice(0, 1);
	}

	#reflect() {
		this.#applyingValue = true;
		setAttrIfChanged(this, "value", joinValues(this.#values, "neo-list"));
		this.#applyingValue = false;
	}

	#sync() {
		const disabled = this.#disabled;
		const selectable = this.#selectable;
		const selected = new Set(this.#values);
		// The elements that own the items' semantics. A row keeps its role and
		// its table becomes the grid, which keeps the table's columns and headers.
		// A row without a table makes the host the grid. Any other item is an
		// option of the host listbox.
		const grids = new Set<HTMLElement>();
		let options = false;
		for (const el of this.#items()) {
			const key = itemKey(el);
			if (key === "" && !warnedNoKey.has(el)) {
				warnedNoKey.add(el);
				console.warn(`<neo-list> item <${el.localName}> has an empty ${ITEM} and can't be selected.`);
			}
			if (isRow(el)) {
				const table = el.parentElement?.closest<HTMLElement>(TABLE);
				grids.add(table && this.contains(table) ? table : this);
			} else {
				options = true;
				if (!el.hasAttribute("role")) el.setAttribute("role", "option");
			}
			const on = selectable && key !== "" && selected.has(key);
			// An option that can't be selected carries no aria-selected.
			if (selectable) setAttrIfChanged(el, "aria-selected", String(on));
			else el.removeAttribute("aria-selected");
			const cmd = boolCommand(el, "disabled");
			if (cmd) setAttrIfChanged(el, "aria-disabled", "true");
			else if (cmd === false) el.removeAttribute("aria-disabled");
			// Not "-1", which a click still focuses.
			if (disabled || itemDisabled(el)) el.removeAttribute("tabindex");
		}
		if (options && grids.size > 0 && !this.#warnedMixed) {
			this.#warnedMixed = true;
			console.warn("<neo-list> mixes rows with other items; a listbox can't hold rows.");
		}
		const owners = new Set(grids);
		if (options) owners.add(this);
		for (const owner of owners) {
			const role = owner.getAttribute("role");
			if (role === null) owner.setAttribute("role", owner === this && options ? "listbox" : "grid");
			else if (role === "table" && !warnedTableRole.has(owner)) {
				warnedTableRole.add(owner);
				console.warn('<neo-list> rows of a role="table" element can\'t be selected; render role="grid".');
			}
			if (this.#multiple && selectable) setAttrIfChanged(owner, "aria-multiselectable", "true");
			else owner.removeAttribute("aria-multiselectable");
			if (disabled) setAttrIfChanged(owner, "aria-disabled", "true");
			else owner.removeAttribute("aria-disabled");
		}
		// A listbox is vertical unless aria-orientation says otherwise.
		if (options && this.getAttribute("orientation") === "horizontal") {
			setAttrIfChanged(this, "aria-orientation", "horizontal");
		} else {
			this.removeAttribute("aria-orientation");
		}
		if (!disabled) this.#seedTabStop();
		// Disabled, the engine gets no items, which stops arrow-key moves.
		this.#engine.refresh();
	}

	// A selection set from outside, such as a binding that lands after connect,
	// hands the tab stop back to #seedTabStop. Focus in the list keeps it.
	#dropTabStop() {
		if (this.contains(document.activeElement)) return;
		for (const el of this.#items()) {
			if (el.getAttribute("tabindex") === "0") el.setAttribute("tabindex", "-1");
		}
	}

	// The listbox pattern puts focus on the first selected item on entry,
	// which the engine keeps as the item with tabindex="0".
	#seedTabStop() {
		const items = this.#items().filter((el) => !itemDisabled(el));
		if (items.some((el) => el.getAttribute("tabindex") === "0")) return;
		items.find((el) => el.getAttribute("aria-selected") === "true")?.setAttribute("tabindex", "0");
	}

	// The enabled item an event hit, unless a control inside the item took it.
	#itemAt(e: Event): HTMLElement | null {
		for (const node of e.composedPath()) {
			if (node === this) return null;
			if (!(node instanceof HTMLElement)) continue;
			if (node.hasAttribute(ITEM)) {
				return node.closest("neo-list") === this && !itemDisabled(node) ? node : null;
			}
			if (node.matches(CONTROL)) return null;
		}
		return null;
	}

	#commit(next: string[]) {
		const values = [...new Set(next)];
		if (values.length === this.#values.length && values.every((v, i) => v === this.#values[i])) return;
		this.#values = values;
		this.#reflect();
		this.#sync();
		this.dispatchEvent(
			new CustomEvent("neo-list-change", {
				bubbles: true,
				detail: { value: this.value, values: [...values] },
			}),
		);
	}

	// Without `multiple` the selected item stays selected, as in a native <select>.
	#toggle(item: HTMLElement) {
		const key = itemKey(item);
		if (key === "") return;
		this.#anchor = key;
		if (!this.#multiple) this.#commit([key]);
		else if (this.#values.includes(key)) this.#commit(this.#values.filter((v) => v !== key));
		else this.#commit([...this.#values, key]);
	}

	// Selects the enabled items from the anchor to item, both included.
	#selectRange(item: HTMLElement) {
		const items = this.#engine.items;
		const to = items.indexOf(item);
		const from = items.findIndex((el) => itemKey(el) === this.#anchor);
		if (from < 0 || to < 0) {
			this.#toggle(item);
			return;
		}
		const range = items.slice(Math.min(from, to), Math.max(from, to) + 1);
		this.#commit([...this.#values, ...range.map(itemKey).filter((k) => k !== "")]);
	}

	// Selects every enabled item, or deselects them when all are selected.
	#toggleAll() {
		const keys = this.#engine.items.map(itemKey).filter((k) => k !== "");
		if (keys.every((k) => this.#values.includes(k))) this.#commit(this.#values.filter((v) => !keys.includes(v)));
		else this.#commit([...this.#values, ...keys]);
	}

	// Shift+click would extend the text selection over the rows.
	#onMouseDown = (e: MouseEvent) => {
		if (e.shiftKey && this.#multiple && this.#selectable && !this.#disabled && this.#itemAt(e)) e.preventDefault();
	};

	#onClick = (e: MouseEvent) => {
		if (e.defaultPrevented || e.button !== 0 || this.#disabled || !this.#selectable) return;
		const item = this.#itemAt(e);
		if (!item) return;
		if (e.shiftKey && this.#multiple) this.#selectRange(item);
		else this.#toggle(item);
		// The prevented Shift+mousedown left focus where it was.
		if (document.activeElement !== item) item.focus({ preventScroll: true });
	};

	#onKeyDown = (e: KeyboardEvent) => {
		if (e.defaultPrevented || e.altKey || this.#disabled || !this.#selectable) return;
		const item = e.target instanceof HTMLElement && this.#engine.items.includes(e.target) ? e.target : null;
		if (!item) return;
		const mod = e.ctrlKey || e.metaKey;
		if ((e.key === " " || e.key === "Enter") && !mod) {
			e.preventDefault();
			if (e.repeat) return;
			if (e.shiftKey && this.#multiple) this.#selectRange(item);
			else this.#toggle(item);
		} else if (mod && !e.shiftKey && e.key.toLowerCase() === "a" && this.#multiple) {
			e.preventDefault();
			this.#toggleAll();
		}
	};
}

if (!customElements.get("neo-list")) {
	customElements.define("neo-list", NeoList);
}
