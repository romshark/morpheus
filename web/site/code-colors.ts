// Entry for min/code_colors.js, the /code-colors/ page's editor.
// The page renders the defaults. <site-code-colors> keeps the previews,
// the contrast badges and the CSS in step with the inputs.
// internal/site/page_code_colors.go renders the same badges and CSS.

type Scheme = "light" | "dark";

// The hex fields' mask \#aaaaaa also takes the letters g to z.
const HEX = /^#[0-9a-f]{6}$/i;

// WCAG AA minimum for body text.
const LOW_CONTRAST = 4.5;

// The rows that color only the previews.
const BASE = new Set(["background", "text"]);

interface Sample {
	language: string;
	label: string;
	value: string;
	before: string;
}

// Colors leaves out an optional token that keeps the text color.
interface Theme {
	name: string;
	colors: Record<string, [light: string, dark: string]>;
}

function normalize(text: string): string | undefined {
	return HEX.test(text) ? text.toLowerCase() : undefined;
}

// luminance and contrast follow WCAG 2.2.
function luminance(hex: string): number {
	const n = Number.parseInt(hex.slice(1), 16);
	const ch = (shift: number) => {
		const c = ((n >> shift) & 0xff) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * ch(16) + 0.7152 * ch(8) + 0.0722 * ch(0);
}

function contrast(a: string, b: string): number {
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

class SiteCodeColors extends HTMLElement {
	// Keyed by "<scheme> <token>".
	#colors = new Map<string, string>();
	// The optional tokens that have their own color.
	#own = new Set<string>();
	#samples: Sample[] = [];
	#themes: Theme[] = [];
	#connected = false;

	connectedCallback(): void {
		if (this.#connected) return;
		this.#connected = true;
		const json = this.querySelector("script[type='application/json']");
		const data = JSON.parse(json?.textContent ?? "{}");
		this.#samples = data.samples ?? [];
		this.#themes = data.themes ?? [];
		// The page renders the first theme.
		for (const cell of this.querySelectorAll<HTMLElement>("td[data-token]")) {
			const swatch = cell.querySelector<HTMLInputElement>("input[type='color']");
			if (swatch) this.#colors.set(this.#key(cell), swatch.value);
		}
		this.addEventListener("input", (e) => this.#onSwatch(e));
		this.addEventListener("neo-textinput-input", (e) => this.#onHex(e as CustomEvent));
		// A masked field fires no neo-textinput-change after typing over its
		// selection, which leaves focusout to revert an invalid edit.
		this.addEventListener("focusout", (e) => {
			if ((e.target as Element).matches("td neo-textinput")) this.#render();
		});
		this.addEventListener("neo-checkbox-change", (e) => this.#onOwn(e as CustomEvent));
		this.addEventListener("neo-select-change", (e) => {
			const { value } = (e as CustomEvent<{ value: string }>).detail;
			const select = e.target as HTMLElement;
			if (select.hasAttribute("data-themes")) this.#onTheme(value);
			else if (select.hasAttribute("data-samples")) this.#onSample(value);
		});
		this.addEventListener("neo-codearea-input", (e) => this.#onType(e as CustomEvent));
		const previews = this.querySelector<HTMLElement>("neo-resizable");
		if (previews) {
			new ResizeObserver(() => {
				this.style.setProperty("--code-colors-previews-height", `${previews.offsetHeight}px`);
			}).observe(previews);
		}
	}

	#key(cell: HTMLElement): string {
		return `${cell.dataset.scheme} ${cell.dataset.token}`;
	}

	#color(scheme: Scheme, token: string): string {
		return this.#colors.get(`${scheme} ${token}`) ?? "#000000";
	}

	#onSwatch(e: Event): void {
		const swatch = e.target;
		if (!(swatch instanceof HTMLInputElement) || swatch.type !== "color") return;
		const cell = swatch.closest<HTMLElement>("td[data-token]");
		if (!cell) return;
		this.#colors.set(this.#key(cell), swatch.value);
		this.#customize();
		this.#render(swatch);
	}

	// Takes a valid hex as it's typed.
	#onHex(e: CustomEvent<{ value: string }>): void {
		const field = e.target as HTMLElement;
		const cell = field.closest<HTMLElement>("td[data-token]");
		if (!cell) return;
		const hex = normalize(e.detail.value);
		if (hex && hex !== this.#colors.get(this.#key(cell))) {
			this.#colors.set(this.#key(cell), hex);
			this.#customize();
		}
		this.#render(field);
	}

	#onOwn(e: CustomEvent<{ checked: boolean }>): void {
		const token = (e.target as HTMLElement).dataset.own;
		if (!token) return;
		if (e.detail.checked) this.#own.add(token);
		else this.#own.delete(token);
		this.#customize();
		this.#render();
	}

	// Any edit turns the theme into "custom".
	#customize(): void {
		this.querySelector("neo-select[data-themes]")?.setAttribute("value", "custom");
	}

	// "custom" names no theme and keeps the colors.
	#onTheme(name: string): void {
		const theme = this.#themes.find((t) => t.name === name);
		if (!theme) return;
		for (const cell of this.querySelectorAll<HTMLElement>("td[data-token]")) {
			const [light, dark] = theme.colors[cell.dataset.token ?? ""] ?? theme.colors.text;
			this.#colors.set(this.#key(cell), cell.dataset.scheme === "dark" ? dark : light);
		}
		this.#own.clear();
		for (const box of this.querySelectorAll<HTMLElement>("neo-checkbox[data-own]")) {
			const own = (box.dataset.own ?? "") in theme.colors;
			if (own) this.#own.add(box.dataset.own ?? "");
			box.setAttribute("checked", String(own));
		}
		this.#render();
	}

	#onSample(language: string): void {
		const sample = this.#samples.find((s) => s.language === language);
		if (!sample) return;
		for (const area of this.querySelectorAll<HTMLElement>("[data-preview] neo-codearea")) {
			const scheme = area.closest<HTMLElement>("[data-preview]")?.dataset.preview;
			area.setAttribute("language", sample.language);
			area.setAttribute("value", sample.value);
			area.setAttribute("aria-label", `${sample.label} sample, ${scheme}`);
		}
		for (const diff of this.querySelectorAll("[data-preview] neo-textdiff")) {
			diff.setAttribute("language", sample.language);
			diff.setAttribute("before", sample.before);
			diff.setAttribute("after", sample.value);
		}
	}

	// Copies the text typed in 1 codearea to the other and to the diffs.
	#onType(e: CustomEvent<{ value: string }>): void {
		const from = e.target as Element;
		for (const area of this.querySelectorAll("[data-preview] neo-codearea")) {
			if (area !== from) area.setAttribute("value", e.detail.value);
		}
		for (const diff of this.querySelectorAll("[data-preview] neo-textdiff")) {
			diff.setAttribute("after", e.detail.value);
		}
	}

	// An optional token has a checkbox and keeps the text color until checked.
	#active(token: string): boolean {
		return this.#own.has(token) || !this.querySelector(`neo-checkbox[data-own="${token}"]`);
	}

	// Writes the colors to every input but the one being edited, and to the
	// badges, the previews and the CSS.
	#render(editing?: Element): void {
		for (const cell of this.querySelectorAll<HTMLElement>("td[data-token]")) {
			const scheme = cell.dataset.scheme as Scheme;
			const token = cell.dataset.token ?? "";
			const color = this.#color(scheme, token);
			const active = this.#active(token);
			const swatch = cell.querySelector<HTMLInputElement>("input[type='color']");
			if (swatch) {
				if (swatch !== editing) swatch.value = color;
				swatch.disabled = !active;
			}
			// An inactive field is empty and shows its "text color" placeholder.
			const field = cell.querySelector<HTMLElement & { value?: string }>("neo-textinput");
			if (field && field !== editing) {
				const value = active ? color : "";
				field.setAttribute("value", value);
				// The attribute can hold value already while the field shows an invalid edit.
				if (field.value !== undefined && field.value !== value) field.value = value;
				field.toggleAttribute("disabled", !active);
			}
			const popover = cell.querySelector<HTMLElement>(".code-colors-contrast");
			if (popover) {
				const ratio = contrast(color, this.#color(scheme, "background"));
				const text = `${ratio.toFixed(1)}:1`;
				const badge = popover.querySelector("neo-badge");
				if (badge) {
					badge.textContent = text;
					if (ratio < LOW_CONTRAST) badge.setAttribute("variant", "danger");
					else badge.removeAttribute("variant");
				}
				popover.querySelector("[data-neo-popover-trigger]")?.setAttribute("aria-label", `Contrast ${text}`);
				const strong = popover.querySelector("[data-ratio]");
				if (strong) strong.textContent = text;
				popover.hidden = !active;
			}
		}
		const tokens = [...this.querySelectorAll<HTMLElement>("td[data-scheme='light']")]
			.map((cell) => cell.dataset.token ?? "")
			.filter((token) => !BASE.has(token) && this.#active(token));
		for (const pane of this.querySelectorAll<HTMLElement>("[data-preview]")) {
			const scheme = pane.dataset.preview as Scheme;
			pane.style.setProperty("--neo-textarea-bg", this.#color(scheme, "background"));
			pane.style.setProperty("--neo-textarea-color", this.#color(scheme, "text"));
			for (const prop of [...pane.style]) {
				if (prop.startsWith("--neo-code-")) pane.style.removeProperty(prop);
			}
			for (const token of tokens) {
				pane.style.setProperty(`--neo-code-${token}`, this.#color(scheme, token));
			}
		}
		const lines = tokens.map((token) => {
			const light = this.#color("light", token);
			const dark = this.#color("dark", token);
			return `\t--neo-code-${token}: ${light === dark ? light : `light-dark(${light}, ${dark})`};\n`;
		});
		const css = `:root {\n${lines.join("")}}\n`;
		this.querySelector("[data-output]")?.setAttribute("value", css);
		this.querySelector("[data-copy]")?.setAttribute("value", css);
	}
}

if (!customElements.get("site-code-colors")) {
	customElements.define("site-code-colors", SiteCodeColors);
}
