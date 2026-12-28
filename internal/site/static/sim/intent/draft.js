// Server handler for the "Save status" example. It answers with the draft it
// saved.

import sim from "/static/datasim.js";

sim.post("/intent/draft/", async (ctx, sse) => {
	sse.patchSignals({ _intent_draft_saved: String(ctx.signals?.intent_draft ?? "") });
});
