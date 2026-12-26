import type { CodeToken, CodeTokenType } from "../code-language";
import { register } from "./register";

const words = (s: string) => new Set(s.split(/\s+/));

// The words common to PostgreSQL, MySQL, SQLite and SQL Server. Words that are
// more often column names, such as name, value and status, are left out.
const KEYWORDS = words(
	`add all alter analyze and any as asc begin between by cascade case check collate column commit
	concurrently conflict constraint create cross current database declare default deferrable delete desc
	distinct do drop each else elseif end escape except exec execute exists explain fetch filter first
	following for foreign from full function grant group having if ignore ilike in index inner insert
	intersect into is isnull join key last lateral left like limit loop materialized merge natural no not
	nothing notnull nulls of offset on only or order outer over partition perform preceding pragma primary
	procedure raise range recursive references rename replace restrict return returning returns revoke right
	rollback row rows savepoint schema select sequence set similar some table temp temporary then ties to
	top transaction trigger truncate unbounded union unique update using vacuum values view when where while
	window with without`,
);
const TYPES = words(
	`array bigint bigserial binary bit blob boolean bool bytea char character cidr clob date datetime
	datetime2 decimal double enum float inet int int2 int4 int8 integer interval json jsonb longtext
	mediumint mediumtext money nchar numeric nvarchar precision real serial smallint smallserial text time
	timestamp timestamptz tinyint tsvector uniqueidentifier unsigned uuid varbinary varchar varying xml`,
);
const CONSTANTS = words("true false null unknown current_date current_time current_timestamp current_user");
// CALLABLE names both a keyword and a function, as in LEFT JOIN and left(a, 2).
const CALLABLE = words("if left replace right");

const sticky = (src: string) => new RegExp(src, "y");
const RULES: [RegExp, CodeTokenType][] = [
	[sticky("--.*"), "comment"],
	// Quoted identifiers.
	[sticky('"(?:[^"]|"")*"?|`[^`]*`?'), "variable"],
	// Parameters. A "?" before "|" or "&" is a JSON operator.
	[sticky("\\$\\d+|:[A-Za-z_]\\w*|@@?[A-Za-z_]\\w*|\\?(?![|&])"), "constant"],
	[sticky("0x[\\da-fA-F]+|(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?"), "number"],
	// Stops before a comment and before a parameter, as in "a=-1--b" and "a=:b".
	[sticky("(?:::|\\?[|&]|(?!--|/\\*|[:@][A-Za-z_@])[-+*/%<>=!~^&|#@:])+"), "operator"],
	[sticky("[()[\\]]"), "bracket"],
	[sticky("[,;.]"), "punctuation"],
];
const STRING = sticky("([EeNnBbXx]?)'");
const DOLLAR = sticky("\\$(?:[A-Za-z_]\\w*)?\\$");
const WORD = /[\p{L}_][\p{L}\p{N}_$]*/uy;

function tokenize(text: string): CodeToken[] {
	const out: CodeToken[] = [];
	let pos = 0;
	const exec = (re: RegExp) => {
		re.lastIndex = pos;
		return re.exec(text);
	};
	const emit = (end: number, type: CodeTokenType) => {
		out.push({ start: pos, end, type });
		pos = end;
	};
	// close returns the offset after the next s, or the end of the text.
	const close = (s: string, from: number) => {
		const i = text.indexOf(s, from);
		return i < 0 ? text.length : i + s.length;
	};
	while (pos < text.length) {
		if (/\s/.test(text[pos])) {
			pos++;
			continue;
		}
		if (text.startsWith("/*", pos)) {
			emit(close("*/", pos + 2), "comment");
			continue;
		}
		const string = exec(STRING);
		if (string) {
			// '' is a quote. Backslashes escape only in E'', as in standard SQL.
			const escapes = /e/i.test(string[1]);
			let i = pos + string[0].length;
			while (i < text.length) {
				if (escapes && text[i] === "\\") i += 2;
				else if (text[i] !== "'") i++;
				else if (text[i + 1] === "'") i += 2;
				else break;
			}
			emit(Math.min(i + 1, text.length), "string");
			continue;
		}
		const dollar = exec(DOLLAR);
		if (dollar) {
			emit(close(dollar[0], pos + dollar[0].length), "string");
			continue;
		}
		const word = exec(WORD)?.[0];
		if (word) {
			const end = pos + word.length;
			const w = word.toLowerCase();
			const call = text[end] === "(";
			let type: CodeTokenType = "variable";
			// A word after a dot is a column or a table, whatever its name.
			if (text[pos - 1] === ".") type = call ? "function" : "variable";
			else if (KEYWORDS.has(w) && !(call && CALLABLE.has(w))) type = "keyword";
			else if (TYPES.has(w)) type = "type";
			else if (CONSTANTS.has(w)) type = "constant";
			else if (call) type = "function";
			emit(end, type);
			continue;
		}
		const rule = RULES.find(([re]) => exec(re));
		if (rule) emit(pos + (exec(rule[0])?.[0].length ?? 1), rule[1]);
		else pos++;
	}
	return out;
}

register("sql", { tokenize });
