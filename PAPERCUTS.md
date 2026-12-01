Papercuts for bloom-image-gallery — small dev/agent/tooling friction points, captured now and
fixed later. See the "papercut" skill for the procedure.

Note: when resolving a git merge conflict here, keep both sides' entries unless they merge cleanly.

---

## 2026-12-01 — `vp test run` never exits and leaves the local API server running
- **Cut:** `vite.config.ts`'s `localApiServer` plugin has `apply: "serve"`, and vitest runs Vite in
  serve mode, so every test run spawns `pnpm run server` (concurrently + tsc --watch + nodemon).
  The tests pass, then vitest prints "close timed out" and hangs; an agent's shell call times out
  and the server processes stay behind, holding port 5000.
- **Idea:** skip the plugin under vitest (e.g. return early when `process.env.VITEST` is set).
- **Context:** hit on BL-17152-pixabay-gateway; had to kill the leftover node processes by hand.
