type Value = string | string[] | null;

interface Saved {
	internals: ElementInternals;
	submission: string | FormData | null;
	state: string;
}

const PROBE = "neo-form-probe";

// Matches what Chrome saves of a form. A control with a `form` attribute is
// saved apart from its form.
const SAVED_CONTROLS = [
	"input:not([type=hidden], [type=password], [type=submit], [type=reset], [type=button], [type=image], [autocomplete=off i], [form])",
	"select:not([autocomplete=off i], [form])",
	"textarea:not([autocomplete=off i], [form])",
	":is(neo-combobox, neo-otp, neo-select, neo-textarea, neo-textinput):not([form])",
].join();

const passwords = new WeakSet<Element>();
const saved = new WeakMap<Element, Saved>();
const upgradeIndexes = new WeakMap<HTMLFormElement, Map<number, Element[]>>();

// defineField defines a form-associated element. The browser restores a field
// when it upgrades, and a deferred script upgrades the fields by tag instead of
// in document order. Chrome and Firefox then lose saved values.
export function defineField(tag: string, field: CustomElementConstructor): void {
	if (customElements.get(tag)) return;
	numberForms();
	customElements.define(tag, field);
	recordIndexes(tag);
}

// Chrome numbers the forms it can't tell apart, such as those without a named
// native control. It counts in document order to save, and by the first restored
// field to restore. Probes of 1 tag upgrade in document order and fix the numbers.
function numberForms(): void {
	const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
	if (navigation?.type !== "back_forward" || customElements.get(PROBE)) return;
	const probes: Element[] = [];
	for (const form of document.forms) {
		if (!form.querySelector(SAVED_CONTROLS)) continue;
		const probe = document.createElement(PROBE);
		form.append(probe);
		probes.push(probe);
	}
	customElements.define(
		PROBE,
		class extends HTMLElement {
			static readonly formAssociated = true;
		},
	);
	for (const probe of probes) probe.remove();
}

// Firefox saves a field under its index in the form at the time of its upgrade.
// Fields of 2 tags can get the same index, and the last one saved replaces the
// other. Each of them then saves the values of all.
function recordIndexes(tag: string): void {
	for (const form of document.forms) {
		for (const [index, field] of [...form.elements].entries()) {
			if (field.localName !== tag) continue;
			const indexes = upgradeIndexes.get(form) ?? new Map<number, Element[]>();
			upgradeIndexes.set(form, indexes);
			const fields = indexes.get(index) ?? [];
			indexes.set(index, fields);
			if (fields.push(field) > 1) addEventListener("pagehide", shareStates);
		}
	}
}

function shareStates(): void {
	for (const form of document.forms) {
		for (const fields of upgradeIndexes.get(form)?.values() ?? []) {
			if (fields.length < 2) continue;
			const all = fields.map((field) => saved.get(field)).filter((s) => s !== undefined);
			const state = all.map((s) => s.state).join("\n");
			for (const { internals, submission } of all) internals.setFormValue(submission, state);
		}
	}
}

// saveField sets the submission of a field and the value to restore when the
// user goes back in history. As in native fields, a password and a field with
// autocomplete="off" save no value, also once the password is revealed. The
// state is never null, because the browser then restores the submission alone,
// which the field doesn't show.
export function saveField(
	host: Element,
	internals: ElementInternals,
	submission: string | FormData | null,
	value: Value,
	password = false,
): void {
	if (password) passwords.add(host);
	const off = host.getAttribute("autocomplete")?.trim().toLowerCase() === "off";
	const state = JSON.stringify([...stateKey(host), ...(off || passwords.has(host) ? [] : [value])]);
	saved.set(host, { internals, submission, state });
	internals.setFormValue(submission, state);
}

// restoredValue returns the value saveField saved, or undefined for none. The
// caller must call saveField in both cases, because Firefox can pass the
// submission and the state of another field.
export function restoredValue(host: Element, state: unknown): Value | undefined {
	if (typeof state !== "string") return undefined;
	const prefix = `${JSON.stringify(stateKey(host)).slice(0, -1)},`;
	const own = state.split("\n").find((line) => line.startsWith(prefix));
	return own === undefined ? undefined : JSON.parse(own)[2];
}

function stateKey(host: Element): [tag: string, name: string] {
	return [host.localName, host.getAttribute("name") ?? ""];
}
