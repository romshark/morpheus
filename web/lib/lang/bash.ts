import type { CodeToken, CodeTokenType } from "../code-language";
import { register } from "./register";

// PREFIX words come before a command, which is colored as one after them.
const PREFIX = new Set(["if", "then", "elif", "else", "fi", "while", "until", "do", "done", "time", "!", "function"]);
const DECLARE = new Set(["export", "local", "declare", "typeset", "readonly"]);
const JUMP = new Set(["return", "exit", "break", "continue"]);

const SPACE = /(?:[ \t\r]|\\\r?\n)+/y;
const COMMENT = /#.*/y;
const WORD = /(?:\\[\s\S]|[^\s\\'"$`;&|<>()])+/y;
const ASSIGN = /([A-Za-z_]\w*(?:\[[^\]\n]*\])?)(\+?=)/y;
const HEREDOC = /(<<(-?))[ \t]*(\\?(["']?)([\w.-]+)\4)/y;
const REDIRECT = /\d*(?:<<<|<>|>>|>\||[<>]&(?:\d+|-)?|[<>])|&>>?/y;
const CONTROL = /&&|\|\||\|&?|&/y;
const CASE_END = /;;&?|;&/y;
const VARIABLE = /\$(?:[A-Za-z_]\w*|[\d@*#?$!-])/y;
const OPTION = /--?[A-Za-z?][\w-]*/y;
const NUMBER = /^-?\d+(?:\.\d+)?$/;
const ARITHMETIC = /(\d[\w#]*)|([A-Za-z_]\w*)|([-+*/%<>=!&|^~?:]+)/y;

interface Heredoc {
	word: string;
	tabs: boolean;
	raw: boolean;
}

function tokenize(text: string): CodeToken[] {
	const out: CodeToken[] = [];
	// heredocs are those whose bodies start after the current line.
	let heredocs: Heredoc[] = [];
	let ticked = false;
	let pos = 0;

	const exec = (re: RegExp) => {
		re.lastIndex = pos;
		return re.exec(text);
	};
	const emit = (end: number, type: CodeTokenType | null) => {
		const to = Math.min(end, text.length);
		if (type && to > pos) out.push({ start: pos, end: to, type });
		pos = to;
	};
	const lineEnd = (from: number) => {
		const i = text.indexOf("\n", from);
		return i < 0 ? text.length : i;
	};

	// expansion consumes the $ or backtick expansion at pos, and returns false
	// if there is none.
	const expansion = (): boolean => {
		if (text[pos] === "`") {
			if (ticked) return false;
			ticked = true;
			emit(pos + 1, "punctuation");
			script("`");
			ticked = false;
			return true;
		}
		if (text.startsWith("$((", pos)) {
			pos++;
			arithmetic();
			return true;
		}
		if (text.startsWith("$(", pos)) {
			pos++;
			emit(pos + 1, "bracket");
			script(")");
			return true;
		}
		if (text.startsWith("${", pos)) {
			let depth = 1;
			let i = pos + 2;
			for (; i < text.length && depth > 0; i++) {
				if (text[i] === "\\") i++;
				else if (text[i] === "}") depth--;
				else if (text.startsWith("${", i)) depth++;
			}
			emit(depth > 0 ? lineEnd(pos) : i, "variable");
			return true;
		}
		const name = exec(VARIABLE);
		if (name) emit(pos + name[0].length, "variable");
		return name !== null;
	};

	// interpolated emits a string from pos to limit, or to the close quote,
	// split around the expansions in it.
	const interpolated = (i: number, limit: number, close: string) => {
		while (i < limit) {
			const ch = text[i];
			if (ch === "\\") i += 2;
			else if (ch === close) {
				emit(i + 1, "string");
				return;
			} else if (ch === "$" || ch === "`") {
				emit(i, "string");
				i = expansion() ? pos : pos + 1;
			} else i++;
		}
		if (limit > pos) emit(limit, "string");
	};

	const heredocBody = ({ word, tabs, raw }: Heredoc) => {
		let end = pos;
		while (end < text.length) {
			const line = text.slice(end, lineEnd(end)).replace(/\r$/, "");
			if ((tabs ? line.replace(/^\t+/, "") : line) === word) break;
			end = lineEnd(end) + 1;
		}
		end = Math.min(end, text.length);
		if (raw) emit(end, "string");
		else interpolated(pos, end, "");
		if (pos === end) emit(lineEnd(end), "constant");
	};

	// arithmetic consumes "((" to "))".
	const arithmetic = () => {
		let depth = 0;
		while (pos < text.length) {
			const ch = text[pos];
			if (ch === "(" || ch === ")") {
				depth += ch === "(" ? 1 : -1;
				emit(pos + 1, "bracket");
				if (depth === 0) return;
				continue;
			}
			if ((ch === "$" || ch === "`") && expansion()) continue;
			const m = exec(ARITHMETIC);
			if (m) emit(pos + m[0].length, m[1] ? "number" : m[2] ? "variable" : "operator");
			else pos++;
		}
	};

	// script consumes commands up to close, or the words of an array if list.
	const script = (close: string, list = false) => {
		// command is true where the next word is a command. word is true inside a
		// word, and keep if that word leaves command as it is.
		let command = !list;
		let word = false;
		let keep = false;
		// target is true before the file name of a redirect.
		let target = false;
		let declares = false;
		let loop = false;
		let test = false;
		// cases holds the state of each open case statement. The ")" after a
		// pattern closes no bracket.
		const cases: ("subject" | "pattern" | "body")[] = [];
		const setCase = (state: "pattern" | "body") => {
			cases[cases.length - 1] = state;
		};
		const endWord = () => {
			if (word && !keep && !target) command = false;
			if (word) target = false;
			word = false;
			keep = false;
		};
		const endCommand = () => {
			endWord();
			command = !list && !test && cases.at(-1) !== "pattern";
			target = false;
			declares = false;
		};
		while (pos < text.length) {
			const ch = text[pos];
			const pattern = cases.at(-1) === "pattern";
			const space = exec(SPACE);
			if (space) {
				endWord();
				pos += space[0].length;
				continue;
			}
			if (ch === "\n") {
				loop = false;
				test = false;
				endCommand();
				pos++;
				const bodies = heredocs;
				heredocs = [];
				for (const h of bodies) heredocBody(h);
				continue;
			}
			if (ch === "#" && !word) {
				emit(pos + (exec(COMMENT)?.[0].length ?? 1), "comment");
				continue;
			}
			if (ch === ")" && pattern) {
				emit(pos + 1, "punctuation");
				setCase("body");
				endCommand();
				continue;
			}
			if (ch === close && !test) {
				emit(pos + 1, close === ")" ? "bracket" : "punctuation");
				return;
			}
			if (ch === ";") {
				const end = cases.length > 0 && exec(CASE_END);
				if (end) setCase("pattern");
				loop = false;
				emit(pos + (end ? end[0].length : 1), "punctuation");
				endCommand();
				continue;
			}
			if (ch === "(") {
				if (pattern || test) {
					emit(pos + 1, pattern ? "punctuation" : "bracket");
					continue;
				}
				if (!word && (command || loop) && text[pos + 1] === "(") {
					arithmetic();
					endCommand();
					continue;
				}
				const array = word && text[pos - 1] === "=";
				emit(pos + 1, "bracket");
				script(")", array);
				// The words after <(...) are still arguments.
				if (target) {
					target = false;
					word = false;
				} else if (!array) endCommand();
				continue;
			}
			if (ch === ")") {
				emit(pos + 1, "bracket");
				endCommand();
				continue;
			}
			const heredoc = exec(HEREDOC);
			if (heredoc) {
				endWord();
				emit(pos + heredoc[1].length, "operator");
				emit(pos + heredoc[0].length - heredoc[1].length - heredoc[3].length, null);
				emit(pos + heredoc[3].length, "constant");
				heredocs.push({ word: heredoc[5], tabs: heredoc[2] !== "", raw: heredoc[3] !== heredoc[5] });
				continue;
			}
			// The digits of "2>" are a file descriptor only at the start of a word.
			const redirect = !(word && /\d/.test(ch)) && exec(REDIRECT);
			if (redirect) {
				endWord();
				emit(pos + redirect[0].length, "operator");
				target = !/&(?:\d+|-)$/.test(redirect[0]);
				continue;
			}
			const control = exec(CONTROL);
			if (control) {
				emit(pos + control[0].length, "operator");
				endCommand();
				continue;
			}
			if (ch === "'" || (ch === "$" && text[pos + 1] === "'")) {
				const escapes = ch === "$";
				let i = pos + (escapes ? 2 : 1);
				while (i < text.length && text[i] !== "'") i += escapes && text[i] === "\\" ? 2 : 1;
				emit(i + 1, "string");
				word = true;
				continue;
			}
			if (ch === '"') {
				interpolated(pos + 1, text.length, '"');
				word = true;
				continue;
			}
			if (ch === "$" || ch === "`") {
				// A "$" before a space is the prompt of a pasted session.
				if (expansion()) word = true;
				else pos++;
				continue;
			}
			const assign = !word && !target && !pattern && (command || declares || list) && exec(ASSIGN);
			if (assign) {
				emit(pos + assign[1].length, "property");
				emit(pos + assign[2].length, "operator");
				word = true;
				keep = true;
				continue;
			}
			const w = exec(WORD)?.[0];
			if (!w) {
				pos++;
				continue;
			}
			const end = pos + w.length;
			if (word) {
				emit(end, text[pos - 1] === "=" && NUMBER.test(w) ? "number" : null);
				continue;
			}
			word = true;
			if (target) emit(end, null);
			else if (cases.at(-1) === "subject" && w === "in") {
				emit(end, "keyword");
				setCase("pattern");
			} else if (w === "esac" && cases.length > 0 && (pattern || command)) {
				emit(end, "keyword");
				cases.pop();
			} else if (pattern) emit(end, null);
			else if (loop && w === "in") {
				emit(end, "keyword");
				loop = false;
			} else if (command) {
				if (w === "{" || w === "}") {
					keep = true;
					emit(end, "bracket");
				} else if (w === "for" || w === "select") {
					loop = true;
					emit(end, "keyword");
				} else if (w === "case") {
					cases.push("subject");
					emit(end, "keyword");
				} else if (w === "[" || w === "[[") {
					test = true;
					emit(end, "keyword");
				} else if (PREFIX.has(w)) {
					keep = true;
					emit(end, "keyword");
				} else if (DECLARE.has(w)) {
					declares = true;
					emit(end, "keyword");
				} else emit(end, JUMP.has(w) ? "keyword" : "function");
			} else if (test && (w === "]" || w === "]]")) {
				test = false;
				emit(end, "keyword");
			} else if (test && /^(?:[=!]?=|=~|!)$/.test(w)) emit(end, "operator");
			else if (NUMBER.test(w)) emit(end, "number");
			else {
				const option = exec(OPTION);
				if (option) emit(pos + option[0].length, "constant");
				emit(end, null);
			}
		}
	};

	script("");
	return out;
}

register("bash", { tokenize });
