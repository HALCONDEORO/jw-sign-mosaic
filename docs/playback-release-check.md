# Compare playback before merging

On pull requests targeting `main`, **Playback comparison / Compare candidate with live Mosaic** tests GitHub's current PR merge result against the version the public site actually serves. The job checks the live `index.html` against the recorded successful Pages deployment's Git commit before and after running the browser tests. It fails rather than guessing if the Pages API, the public bytes or the baseline commit does not match. See the check's logs for the candidate commit, SHA-256 and both versions' scenario results. If the PR base or head changes, or another Pages deployment finishes before merging, rerun the comparison and confirm it is for the current merge result. A dry run can also be started from Actions after this workflow is on the default branch, or run the commands below.

This workflow is read-only: no `push` trigger, deployment permissions, build, upload, release artifact or deployment. It does not change Pages Source, permissions or branch rules. Under the current branch-publishing configuration, merging normally still publishes by the existing route; a missing or failed comparison does not block the merge. Treat the green comparison for the current PR result as a manual review requirement. Enforcing it would require a separate, approved change to require the check on `main`, require an up-to-date merge result where supported, and prevent unreviewed direct pushes or bypasses. That would gate merges, not verify which bytes GitHub later serves. Re-check the deployed commit and public HTML after publishing.

With Git, Node.js 22 and FFmpeg installed:

```sh
npm ci
npx playwright install chromium
node scripts/deployed-pages-baseline.cjs
npm run test:playback -- --baseline <verified-live-commit>
MOSAIC_EXPECTED_BASELINE=<verified-live-commit> node scripts/deployed-pages-baseline.cjs
```

The test gives both versions the same offline catalogue and 110 synthetic videos at 240p in fresh Chromium pages. All clocks must advance and currently visible videos must submit advancing frames. In a separate scenario, one video stops advancing without an error. The test checks that the tile can rejoin without pausing, seeking, reloading or rewinding its peers. Pause must hold all clocks. A failure on the old version is recorded for comparison; a candidate failure blocks the comparison result even if the old version also failed.

This is not a capacity test of 110 real JW streams. For playback changes, also test the same real selection, song and quality against both versions, measure how many clocks and visible frames advance and for how long, and record missing source videos separately from failed lookups. Inspect the public site after Pages publishes.
