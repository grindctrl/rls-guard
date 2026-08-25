# rls-guard — build status

## Verified 2026-08-25 (by user-run commands, output pasted in session)

- `npm run typecheck` → exit 0, silent
- `npm test` → **42 passed**, 12 integration skipped (no local Docker; CI runs them)
- Branch `rls-guard-v0.1`, 5 commits:
  - `480a9a7` docs: spec+plan+status
  - `f97cc50` chore: scaffold, vitest, smoke
  - `72c4d04` feat: guard/query/core with unit suites
  - `b29be36` test: self-skipping integration vs real postgres
  - `7a78e06` docs: OSS kit, CI, changesets
- Uncommitted: YOUR_ORG→mhhmod placeholder patch (README/SECURITY), package.json
  repository/homepage/bugs/keywords, this file.

## Fixes applied during machine verification

1. tsconfig.json was never written (transcription gap) → tsc printed help banner.
   Written; then `lib: ["ES2022"]` added for `ErrorOptions`.
2. All relative imports got `.js` extensions (NodeNext ESM requirement).
3. core.test.ts imported RlsGuardConfigError from core → moved to guard.
4. asRole test used `.rejects` on a synchronously-throwing fn → now `expect(fn).toThrow`
   (sync throw is the spec §5 fail-fast contract).

## Remaining to launch (T12)

- [ ] Final whole-implementation review (subagent if classifier recovered, else static)
- [ ] User creates github.com/mhhmod/rls-guard (empty, no init)
- [ ] Commit placeholder patch, push branch, open PR → merge to main
- [ ] Verify CI green (this is where the 12 integration tests actually run)
- [ ] Seed ≥5 good-first-issue issues
- [ ] npm name check (`npm view rls-guard` → expect E404), changeset, publish (needs user npm login)
