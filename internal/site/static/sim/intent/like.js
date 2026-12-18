// Server handler for the "Server-rendered like" example. It saves the like and
// answers with the button rendered for the new state. The page keeps both
// renders in <template> elements, in place of a Templ render.

import sim from "/static/datasim.js";

let liked = false;

sim.post("/intent/like/", async (_ctx, sse) => {
	await sse.delay(1200);
	liked = !liked;
	sse.patchElements(document.getElementById(`intent-like-${liked}`).innerHTML.trim());
});
