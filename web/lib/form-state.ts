type Value = string | string[] | null;

const passwords = new WeakSet<Element>();

function stateKey(host: Element): string {
	return `${host.localName}\n${host.getAttribute("name") ?? ""}\n`;
}

// fieldState returns the 2nd argument of setFormValue. The browser saves it and
// passes it to formStateRestoreCallback when the user goes back in history.
// As in native fields, the state holds no value with autocomplete="off" and for
// a password, also once the password is revealed. It is never null, because the
// browser then restores the submitted value alone, which the field doesn't show.
export function fieldState(host: Element, value: Value, password = false): string {
	if (password) passwords.add(host);
	const off = host.getAttribute("autocomplete")?.trim().toLowerCase() === "off";
	return stateKey(host) + (off || passwords.has(host) ? "" : JSON.stringify(value));
}

// restoredValue returns the value fieldState saved, or undefined for none.
// The caller must call setFormValue in both cases. Firefox can pass the state of
// another field when a deferred script upgrades them out of document order.
export function restoredValue(host: Element, state: unknown): Value | undefined {
	const key = stateKey(host);
	if (typeof state !== "string" || !state.startsWith(key) || state === key) return undefined;
	return JSON.parse(state.slice(key.length));
}
