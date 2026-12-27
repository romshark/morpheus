import type { AriaRef } from "./aria-ref";
import { retryWhileParsing } from "./document-parsing";
import { visibleText } from "./label-name";
import { setAttrIfChanged } from "./neo-morph-resilient";

const DESCRIPTION_ID = "description";

// Host attributes a [FieldName] reads. The element observes them and calls
// [FieldName.queue] when one changes.
export const NAME_ATTRS = ["aria-label", "aria-labelledby"];
export const NAME_AND_DESCRIPTION_ATTRS = [...NAME_ATTRS, "aria-describedby"];

// Light-DOM IDREFs and labels don't resolve from a field in a shadow root.
// FieldName resolves them on the host and passes their text to `apply`, "" for
// none, again whenever that text changes. aria-labelledby precedes aria-label,
// as in the accessible name computation.
export class FieldName {
	#host: HTMLElement;
	#labels: () => Iterable<Node>;
	#apply: (name: string, description: string) => void;
	#sources: Node[] = [];
	#observer = new MutationObserver(() => this.#sync());
	#queued = false;

	constructor(host: HTMLElement, labels: () => Iterable<Node>, apply: (name: string, description: string) => void) {
		this.#host = host;
		this.#labels = labels;
		this.#apply = apply;
		// Catches a referenced element that was replaced or added later.
		host.addEventListener("focusin", this.#sync);
	}

	// Deferred to a microtask: a morph may patch the referenced elements after
	// the host.
	queue() {
		if (this.#queued) return;
		this.#queued = true;
		queueMicrotask(() => {
			this.#queued = false;
			if (this.#host.isConnected) this.#sync();
		});
	}

	disconnect() {
		this.#observer.disconnect();
		this.#sources = [];
	}

	#sync = () => {
		// Referenced elements and label text may come after the host.
		retryWhileParsing(this.#host, this.#sync);
		const named = refs(this.#host, "aria-labelledby", "ariaLabelledByElements");
		const described = refs(this.#host, "aria-describedby", "ariaDescribedByElements");
		const labels = Array.from(this.#labels());
		this.#watch([...named, ...described, ...labels]);
		const name = this.#text(named) || this.#host.getAttribute("aria-label")?.trim() || this.#text(labels);
		this.#apply(name, this.#text(described));
	};

	#watch(sources: Node[]) {
		if (sources.length === this.#sources.length && sources.every((s, i) => s === this.#sources[i])) return;
		this.#observer.disconnect();
		this.#sources = sources;
		for (const s of sources) this.#observer.observe(s, { childList: true, characterData: true, subtree: true });
	}

	#text(nodes: Node[]): string {
		return (
			nodes
				// The host may sit in its label, and its options are not its name.
				.map((n) => visibleText(n, this.#host))
				.join(" ")
				.replace(/\s+/g, " ")
				.trim()
		);
	}
}

// Names and describes a native field in the shadow root of a form-associated host.
export function nativeFieldName(host: HTMLElement, internals: ElementInternals, field: HTMLElement): FieldName {
	const description = document.createElement("span");
	// biome-ignore lint/plugin/no-id-write: the span is in the shadow root
	description.id = DESCRIPTION_ID;
	description.hidden = true;
	host.shadowRoot!.append(description);
	return new FieldName(
		host,
		() => internals.labels,
		(name, text) => {
			setOrRemove(field, "aria-label", name);
			if (description.textContent !== text) description.textContent = text;
			setOrRemove(field, "aria-describedby", text && DESCRIPTION_ID);
		},
	);
}

// The labels of a host that is not form-associated, where only a wrapping
// <label> can name it.
export function wrappingLabel(host: Element): Element[] {
	const label = host.closest("label");
	return label ? [label] : [];
}

export function setOrRemove(el: Element, attr: string, value: string) {
	if (value) setAttrIfChanged(el, attr, value);
	else el.removeAttribute(attr);
}

// Reflection also returns the elements a script set without IDs, as
// setAriaRef does for a tooltip.
function refs(host: Element, attr: AriaRef, prop: string): Element[] {
	const reflected = (host as unknown as Record<string, readonly Element[] | null | undefined>)[prop];
	if (reflected) return [...reflected];
	const ids = host.getAttribute(attr)?.trim();
	if (!ids) return [];
	const root = host.getRootNode() as Document | ShadowRoot;
	return ids
		.split(/\s+/)
		.map((id) => root.getElementById?.(id))
		.filter((el) => el != null);
}
