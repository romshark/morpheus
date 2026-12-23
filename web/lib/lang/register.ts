import type { CodeLanguage } from "../code-language";

interface Definer {
	defineLanguage(name: string, language: CodeLanguage): void;
}

// register defines language through the first of <neo-codearea> and
// <neo-textdiff> to be defined. Both elements share 1 registry, which makes 1
// definition serve both. A language file may load before or after the bundle.
export function register(name: string, language: CodeLanguage): void {
	void Promise.any(["neo-codearea", "neo-textdiff"].map((tag) => customElements.whenDefined(tag))).then((c) =>
		(c as unknown as Definer).defineLanguage(name, language),
	);
}
