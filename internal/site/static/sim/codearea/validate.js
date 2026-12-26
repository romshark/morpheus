// Server handler for the "Morphing error marks" example. It parses the posted
// config, a flat JSON object, and renders the element with its error marks.
// JSON.parse isn't enough because it doesn't report where a value is.

import sim from "/static/datasim.js";

const STRING = /^"(\\(["\\/bfnrt]|u[\da-fA-F]{4})|[^"\\\x00-\x1f])*"/;
const LITERAL = /^(-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?|true|false|null)/;
const VALUE = new RegExp(`${STRING.source}|${LITERAL.source}`);

function check(key, value) {
	const whole = Number.isInteger(value);
	if (key === "port" && !(whole && value >= 1 && value <= 65535))
		return "port must be a whole number from 1 to 65535";
	if (key === "replicas" && !(whole && value >= 1))
		return "replicas must be a whole number from 1";
}

function validate(text) {
	const errors = [];
	let start = 0;
	let end = 0;
	const read = (token, expected) => {
		start = end + text.slice(end).search(/[^ \t\r\n]|$/);
		const match = text.slice(start).match(token);
		if (!match) throw `expected ${expected}`;
		end = start + match[0].length;
		return match[0];
	};
	try {
		read(/^{/, "{");
		do {
			const key = JSON.parse(read(STRING, "a field name in double quotes"));
			read(/^:/, ":");
			const value = JSON.parse(read(VALUE, "a string, number, true, false or null"));
			const message = check(key, value);
			if (message) errors.push({ start, end, message });
		} while (read(/^[,}]/, ", or }") === ",");
		read(/^$/, "nothing after }");
	} catch (message) {
		errors.push({ start, end: Math.min(start + 1, text.length), message });
	}
	return errors;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

sim.post("/codearea/validate/", async (ctx, sse) => {
	const text = ctx.signals.codearea_config;
	// Without the trailing space, a missing } marks the last visible character.
	const marks = validate(text.trimEnd()).map(
		(e) => `<neo-code-mark start="${e.start}" end="${e.end}">${e.message}</neo-code-mark>`,
	);
	sse.patchElements(`<neo-codearea id="codearea-config" language="json" aria-label="Service config"
	data-on:neo-codearea-change="$codearea_config = evt.detail.value; @post('/codearea/validate/')"
	value="${esc(text)}">${marks.join("")}</neo-codearea>`);
});
