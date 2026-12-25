## Verification rules
- Do NOT run `npm run build` (or `cd maxhanna.client && npm run build`) after edits unless I explicitly ask for a production build.
- To verify TypeScript/Angular changes, run `npx --prefix maxhanna.client tsc --noEmit` instead.
- If a change only touches CSS, HTML text, or comments, skip build and typecheck commands completely.