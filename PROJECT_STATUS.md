# Project status

> **Status: FROZEN — maintenance only / no long-term maintenance commitment**

This status applies only to the RSLN-creator personal fork of Study-Mate, not the upstream project. The fork is intentionally paused. No new features, redesigns, routine dependency upgrades or opportunistic refactors should be started. There is no long-term maintenance plan for this fork.

## Maintenance policy

- Keep the present source, history, licensing and installation instructions intact.
- Consider narrowly scoped changes only for a concrete reproducible breakage, security issue, data-loss risk or necessary compatibility fix, and only when the maintainer explicitly chooses to act.
- Record the reproduction, scope, smallest relevant test/build result and any unverified behavior before an isolated maintenance change.
- A return to active development requires an explicit maintainer decision; no automatic reopening is planned.

## Validation boundary

On 2026-12-27, the isolated Node.js 24.24.0 test `node --test scripts/tests/test_recite_pipeline_e2e.mjs` passed 7/7 at commit `0c508d58b237a18daef84e3d5435dc53f963893b`. That synthetic pipeline result is not acceptance of the full learning application or a guarantee of continuing updates.

## Upstream

The [upstream Study-Mate project](https://github.com/Miaotofu01/Study-Mate) retains its own independent maintenance decisions and attribution.
