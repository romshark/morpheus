import { retryWhileParsing } from "./document-parsing";

// A wrapping <label> names a native <input>, not a custom element. Copy the
// label's text to aria-label unless the author names the host. Writes only when
// aria-label is absent, which lets a resync watching aria-label settle in 1 pass.
export function nameFromLabel(host: Element): void {
	if (host.hasAttribute("aria-label") || host.hasAttribute("aria-labelledby")) return;
	const label = host.closest("label");
	if (!label) return;
	// The rest of the label may come after the host.
	if (retryWhileParsing(host, () => nameFromLabel(host))) return;
	const text = visibleText(label).replace(/\s+/g, " ").trim();
	if (text) host.setAttribute("aria-label", text);
}

// The text of `node` without that of `skip` and of aria-hidden parts, such as
// the "*" of a required field.
export function visibleText(node: Node, skip?: Node): string {
	if (node === skip) return "";
	if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
	return Array.from(node.childNodes, (c) =>
		c instanceof Element && c.getAttribute("aria-hidden") === "true" ? "" : visibleText(c, skip),
	).join("");
}

// The text of a generated control's label: the host's `name` attribute, which
// lets a page translate it, else the English default. An empty value counts as
// absent, because an empty aria-label names nothing. {n} stands for n.
export function labelAttr(host: Element, name: string, dflt: string, n?: number): string {
	const v = host.getAttribute(name);
	const text = v === null || v === "" ? dflt : v;
	return n === undefined ? text : text.replaceAll("{n}", String(n));
}
