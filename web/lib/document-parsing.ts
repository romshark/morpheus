// When the bundle defines an element before the parser reaches its children
// (a blocking script ahead of the markup), connectedCallback runs at the
// start tag, before the children it binds exist.

// True while the document is still parsing. A missing child may not be
// parsed yet, which is not an authoring error.
function stillParsing(): boolean {
	return document.readyState === "loading";
}

const pending = new WeakSet<Element>();
const warned = new WeakSet<Element>();

// Runs `connect` 1 time, when the host's descendants change or on
// DOMContentLoaded. A MutationObserver callback runs before the next paint,
// which lets the host bind before its children render.
function retryOnChange(host: Element, connect: () => void, attributes: boolean): void {
	if (pending.has(host)) return;
	pending.add(host);
	const observer = new MutationObserver(retry);
	observer.observe(host, { childList: true, subtree: true, attributes });
	if (stillParsing()) document.addEventListener("DOMContentLoaded", retry);
	function retry() {
		observer.disconnect();
		document.removeEventListener("DOMContentLoaded", retry);
		pending.delete(host);
		if (host.isConnected) connect();
	}
}

// Reruns `connect` while the document parses. Returns false once the
// document is parsed.
export function retryWhileParsing(host: Element, connect: () => void): boolean {
	if (!stillParsing()) return false;
	retryOnChange(host, connect, false);
	return true;
}

// For a host that can't work without its children. Reruns `connect` when they
// change, also after parsing, because a morph can insert the host empty and
// fill it later. `connect` calls this again while a child is missing.
// Attributes count as a change, because a morph can turn a placeholder into
// the missing child by adding its data-neo-* mark.
export function awaitChildren(host: Element, connect: () => void, required: string): void {
	retryOnChange(host, connect, true);
	if (stillParsing() || warned.has(host)) return;
	// Deferred, because the morph that inserted the host may fill it in the same
	// task. An empty host is one the server fills later, not a mistake.
	setTimeout(() => {
		if (!pending.has(host) || !host.isConnected || !host.firstElementChild || warned.has(host)) return;
		warned.add(host);
		console.warn(`<${host.localName}> requires ${required}.`);
	});
}
