# Property oracle and SQL fixture contracts

## 1. Scope / trigger

Applies when adding historical-bug properties or changing a SQL test fixture. These contracts were checked in PR #19 at `e812ee0ad5760ff780b2ecb6a6cf0c3833bd4191`; that review is recorded independently from its later main integration. The implementation lives in `test/props/helpers.js`, `mutants.js`, `deployment-contracts.test.js` and `fixture-lifecycle.test.js` on that line. Do not copy those helpers into another test suite merely to share a pattern.

A test must distinguish a product counterexample from a broken probe or failed cleanup. A green mutant check is evidence only when the changed implementation actually ran and violated the expected behavior.

## 2. Signatures

- `world(data = {}, { env = {}, mutant, verify = true } = {})` creates one isolated SQL database and temporary data directory and returns its real modules plus `read()`, `restart()` and `close()`.
- `world.close()` is a regular function returning one cached cleanup Promise. Concurrent, repeated and post-rejection calls return that same Promise; cleanup runs once.
- `replay(data, fn, options)` returns `fn`'s value after cleanup, or propagates the original failure and every cleanup failure.
- `replaceUnique(source, { id, before, after })` requires exactly one nonempty mutation target.
- `rejectMutant(id, run, expected = { code: 'ERR_ASSERTION' })` accepts only the intended behavior failure; `throwMutant` adapts a synchronous probe to it.

## 3. Contracts

- Isolate the database, `DATA_DIR`, module cache and loader for every world. Snapshot and restore `DATA_DIR`, `DATABASE_URL`, `JWT_SECRET`, `FORCE_PASSWORD_LOGIN`, `OIDC_ALLOW_INSECURE_HTTP` and `TRIPWISE_STORE_VERIFY`, including whether a variable was absent.
- Attempt flush when the DB is not failed, then DB close, database drop and directory recycling. A failure at one stage must not skip later resource cleanup.
- Restore the original loader and clear source modules before dropping/recycling. Environment restoration belongs in an independent `finally`, so a recycle failure cannot bypass it.
- Keep original Error objects in `AggregateError.errors` / `cause`; retaining only a concatenated message loses identities and classification.
- Extract a stable enclosing shell/Node block independently of the predicate or assertion being mutated. Both the real and mutated block must execute the full input matrix. Assert observed outcomes, not merely a source-text match.
- Missing/duplicate extraction anchors or mutation targets are invalid setup. They never prove that a historical bug was caught, even when `expected` is `() => true`.

## 4. Validation and error matrix

| Condition | Required result |
|---|---|
| Real implementation, valid fixture | Property passes and real resources close |
| Applied historical mutant violates the specified property | Expected behavior assertion can count as a kill |
| Missing, duplicate or changed mutation/extraction anchor | `invalid_mutant`; bypass the expected-error matcher |
| DB close, drop or recycle fails | `fixture_cleanup_failed`; bypass the matcher and retain all stage errors |
| Callback/setup fails and cleanup also fails | Aggregate both; keep the callback/setup error as the original cause |
| An actually applied mutant causes only final-flush `storage_inconsistent` | Preserve and classify that behavior failure; any additional cleanup-stage fault forces fixture failure |
| Repeated close during or after failure | Same Promise and same settled failure, without a second cleanup |

## 5. Good / base / bad cases

- Base: successful replay returns the callback value only after resources are released and globals restored.
- Good: the visibility oracle executes all five visibility cases; the historical guard accepts unsafe cases and the behavioral assertion detects that result. The version oracle executes all sixteen expected/actual combinations in the real Node block.
- Good: real DB drop and directory recycling still happen in fault-injection tests; errors injected after those boundaries prove propagation without intentionally leaking test resources.
- Bad: mutate a guard that is also the extraction anchor, then count the resulting missing-anchor assertion as a killed mutant.
- Bad: set `closed = true` before awaited cleanup, suppress its rejection and rely on a second close to finish. The second call then hides the first failure.

## 6. Required tests

- Real and mutant interpreter execution counts and outcomes; harmless predicate formatting; absent/duplicate/changed anchors and targets; permissive matchers cannot consume setup faults.
- Same pending/rejected close Promise, original-plus-cleanup error identity, all cleanup stages attempted, environment and loader restored, setup failure retained and genuine cleanup faults never counted as kills.
- Applied-mutant flush-only mismatch versus mismatch plus DB-close/drop/recycle failure, with different classifications and all errors retained.
- Run both database suites, smoke, browser cleanup and Docker checks only in GitHub Actions. Record exact tests-only red and final green head/run IDs. Skipped jobs and intentional TODO counterexamples remain explicit; neither is a passing proof.

## 7. Wrong vs correct

Wrong: `catch { await world.close().catch(() => {}); }` followed by another close. It discards the evidence and cannot repair a cached failure.

Correct: capture the callback error, await the one cleanup Promise, aggregate both failures if necessary, and restore managed globals independently of recycling. An invalid fixture fails the test run instead of satisfying the expected mutant matcher.
