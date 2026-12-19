# Local implementation evidence register

**For reviewers and release owners · 2026-12-19.** What has actually been demonstrated? This register records **local synthetic evidence** produced by commands in the repository, with revision, command and observed result. It never substitutes for external operational evidence in the [verification matrix](verification.md). External gates remain blocked until an authorized operator records them.

## How to read entries

Each entry states the repository revision, the exact command, the observed result and whether any external condition remains unverified. A passing local entry means the executable software and fixtures behaved as specified in isolation. It does not prove live hosting, real identity, real DNS, provider quotas, real subscriber delivery, privacy legal review, human accessibility/comprehension trials, paired Portal revisions, real classroom evidence or public opening authority.

## Step 1 · Foundation and M1

- Revision: `9a28ea5` (implementation); review fixes recorded in the next commit.
- Command: `npm run check` (`tsc --noEmit`, `oxlint src tests scripts`, Node test runner).
- Observed result: type check, lint and 50 tests passed; deterministic M1 math covered month arithmetic, thresholds, union/overlap, gaps, delayed recovery, late corrections, performance percentiles, expiry and strict UTC handling.
- External gates: all operational gates remain unverified; only local synthetic fixtures were exercised.
