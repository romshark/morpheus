// Server handlers for the autocomplete examples. Each field @posts here
// on every debounced keystroke; the handlers filter a static city list
// by the bound query signal and morph the matches as
// <neo-option> rows into the suggestions slot container. A query with no
// match morphs in a [data-neo-empty-results] status row (popover stays
// open); an empty query morphs the container empty (popover closes). The
// fields keep whatever the user typed either way. The chips variant also
// excludes values that have already been committed.

import sim from "/static/datasim.js";

const esc = (s) =>
	String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const CITIES = [
	"Amsterdam", "Athens", "Barcelona", "Berlin", "Bogotá", "Boston",
	"Brussels", "Budapest", "Buenos Aires", "Cairo", "Cape Town",
	"Copenhagen", "Dublin", "Helsinki", "Istanbul", "Lisbon", "London",
	"Madrid", "Melbourne", "Mexico City", "Milan", "Montréal", "Mumbai",
	"Munich", "Nairobi", "Osaka", "Oslo", "Paris", "Porto", "Prague",
	"Reykjavík", "Rome", "San Francisco", "São Paulo", "Seoul", "Singapore",
	"Stockholm", "Sydney", "Tokyo", "Toronto", "Vienna", "Warsaw", "Zürich",
];

const patchCitySuggestions = (sse, raw, id, selected = []) => {
	const q = raw.trim().toLowerCase();
	const selectedValues = new Set(selected.map(String));
	const catalogMatches = q ? CITIES.filter((c) => c.toLowerCase().includes(q)) : [];
	const selectedMatches = catalogMatches.filter((c) => selectedValues.has(c));
	const matches = catalogMatches.filter((c) => !selectedValues.has(c)).slice(0, 8);
	let body = "";
	if (q && matches.length === 0) {
		const exactSelected = selectedMatches.find((c) => c.toLowerCase() === q);
		if (exactSelected) {
			body = `<div data-neo-empty-results>"${esc(exactSelected)}" is already selected.</div>`;
		} else if (selectedMatches.length > 0) {
			body = "<div data-neo-empty-results>All matching cities are already selected.</div>";
		} else {
			body = `<div data-neo-empty-results>No cities match "${esc(raw.trim())}".</div>`;
		}
	} else {
		body = matches.map((c) => `<neo-option value="${esc(c)}">${esc(c)}</neo-option>`).join("");
	}
	sse.patchElements(`<neo-datalist id="${id}" slot="suggestions">${body}</neo-datalist>`);
};

sim.post("/textinput/suggest/", async (ctx, sse) => {
	patchCitySuggestions(sse, String(ctx.signals?.city_q ?? ""), "city-autocomplete-suggestions");
});

sim.post("/textinput/suggest-chips/", async (ctx, sse) => {
	const selected = ctx.signals?.city_chips_values;
	patchCitySuggestions(
		sse,
		String(ctx.signals?.city_chips_q ?? ""),
		"city-autocomplete-chips-suggestions",
		Array.isArray(selected) ? selected : [],
	);
});
