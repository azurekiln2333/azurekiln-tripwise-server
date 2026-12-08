# PR #19 repair journal — 2026-12-08

Session `01a25437-0a04-775c-b1d5-6e17e4543560`; implementation owner, **not** independent reviewer. Coordinator Codex wA8:p9; Claude pane closed. Runtime verified from PI environment: newapi/gpt-6.1-sol, thinking max.

## Read gate and scope

- AGENTS read first. Current-session full repository read completed before edits:35src,65test,12non-image web,6scripts,5docs,15specs,root config,3active task artifacts,related archived contracts and complete PRdiff. Large/truncated reads completed. Detailed per-file checklist `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/fix19/read-ledger.md`.
- Initial own branch `feat/tw-bug-props@f1b46e2f03fbecebcb32444789f42af69c962d5e`, clean. Only write worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-bug-props-20261206`. No edits to main/other worktrees or PR text/comments.
- Verified main3f8bb7c / CI47987778976 completed success through gh; merged only that approvedmain as46721ae without conflicts. No source/sharedharness/CI/package edits authored; browser SIGTERM10000/alwayscleanup/image-needs-e2e unchanged.

## Commits and CI

| Step | Commit | Push run | PR run | Result |
|---|---|---|---|---|
| P2(1) tests only | c1c3c7344d55e37ea0fdad92c2d66cdfe3f798d9 |47999957637|47999965782|both DB red;4new oracle regressions failed on reviewed extraction assertions|
| P2(1) minimal fix |a881e356b3c6848d0eeb7309541050f1f95b6ecc|48001785456|48001796901|PostgreSQL/MySQL/Chromium/Docker success|
| P2(2) tests only |20ee2b07f1e1657dfd033be87606f0fc2bfcb6b1|48002642603|48002653091|both DB red;all5new lifecycle registrations failed on reviewed cleanup contract|
| P2(2) minimal fix |e910454591d415c95f115ebde6db3beb99ae172c|48004267194|48004274156|PostgreSQL/MySQL/Chromium/Docker success|

Exact code-head PR log:55files perDB including16props,smoke120/0each,Chromium8passed + independentcleanup,Compose8/8andbothdatabase runtime/restart/instance-lock checks. Image/release **skipped** by branch/event condition, not publication success. Final documentation-head checks remain required; finalSHA/run IDs are reported externally to coordinator after green.

## Repairs

1. Deployment oracle extracts stable enclosing shell/wholeNode block independent of mutatedpredicate/assertion. Fixed/mutant execute same5/16matrix. Delegating execution probes confirm actual unsafebehavior, not extractionassertions. `replaceUnique` and enclosingblock failures are `invalid_mutant`, rethrown before any killmatcher, including permissivepredicate. Formattingregressions still execute.
2. `close()` returns samecachedcleanupPromise for pending/rejected/repeatedcalls. All flush/db.close/drop/recycle failures retained; laterstages still run. replay/setup errors combined with originalcounterexample in AggregateError/errors/cause. Independentfinally restoresenv even after recyclefailure. fixture_cleanup_failed bypasses killmatcher. Only actuallyapplied-mutant flush-onlystorage_inconsistent remains behaviorclassified; noerror discarded and any realcleanupfailure alwaysforcesfixturefailure.5new realresourceboundaryfault tests cover errorvisibility,env/loaderrestore,promiseidentity,matcherbypass,combinedflush+cleanupandsetupfailures.

## Static quality and preservation

- trellis-before-dev + static trellis-check applied. No local tests/builds/install/package/browser commands. CIlogs andtempdiffs only under externalfix19; no worktree runtimeoutputs orfiledeletes.
- All16propertyfiles and4TODO retained. Baseline demoaccount-rename bug recordedonly; productioncounterexamples not mixedinto repair.
- ConventionalCommits lowercaseEnglish imperative <=72,noattribution. Only ownpaths staged afterstatusinspection. Bug-map now invalidates original b3872db/bd82e60 R claims,recordsR4andcleanupred/green.
- Spec-sync judged useful, but .trellis/spec outsideownership: concretecontracts preserved inbug-map forspecowner,nowidening.
- Latest measured usage beforefinaldocs:input202524/cacheRead428063,total631263 (laterusage mustbe readfromactualJSONL beforeDONE). Fullhandoff saved externalfix19/implementation-handoff.md before700k. Ifrotationneeded,persistROTATEandnotifycoordinator,notretryloop.

## Next gate

Commit/push evidence docs,verifyexactfinalSHApush+PRgreen,freezeandreportDONEfix-review-19 withfile:line,redgreenruns,readledger,actualJSONLinput+cacheRead. AnotherfreshPi independentlyreviews; thissession doesnotapprove/mergemain,archiveparentordeleteotherbranches/worktrees.
