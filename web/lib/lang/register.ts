import type { CodeLanguage } from "../code-language";

interface Definer {
	defineLanguage(name: string, language: CodeLanguage): void;
}

// register defines language through whichever of <neo-codearea> and
// <neo-textdiff> is defined first, which lets a language file load before or
// after the bundle. Both share 1 registry.
export function register(name: string, language: CodeLanguage): void {
	void Promise.any(["neo-codearea", "neo-textdiff"].map((tag) => customElements.whenDefined(tag))).then((c) =>
		(c as unknown as Definer).defineLanguage(name, language),
	);
}
