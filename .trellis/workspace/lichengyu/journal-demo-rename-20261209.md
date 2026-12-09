# Demo account rename and request cache repair — 2026-12-09

PR24, fix/tw-demo-rename; baseline ef199466720b06330c765e146b32615ee67c3ab0.

Capture the normalized account change before Object.assign, then revoke the affected user's old credentials. Reload shared demo data at each synchronous request dispatch boundary after simulated latency, preventing an already-open client from restoring revoked credentials. User explicitly approved only this shared request-cache expansion. Remote requests, UI and token formats are unchanged.

Two genuine red stages: 3d0c156 push48146106461/PR48146292120 for alias-based rename, then fe32303 push48150739459/PR48150752066 for independent open-client cache writeback. f7ffc1cb had one green push and one red PR; it is not claimed dual-green. Cancelled da3acb6 runs are not acceptance evidence. Final code 888ccf6882dc7c8515943588c430bc1e836253e5 passes push48154688086/PR48154700938:44 files per database,120/0 smoke,16 browser scenarios, actual cleanup,Compose8/8 and both SQL runtime/restart/lock. Tests were retained through the cache fix.

Raw evidence lives externally under the task handoff demo-rename directory. Final documentation-head CI and another fresh independent Pi full-repository/diff review remain required. This records implementation, not review approval. No local test/build/install/browser execution and no existing PR body/comment changes.

Follow-up supersedes that initial final-code checkpoint. Quota tests `1f0d71f` exposed discarded in-memory mutations; `492a35f` preserves memory and confirms persistence by readback. Its SQL/Docker greens did not establish browser acceptance. Tests `3d18f07` then exposed actual warm/cold stale reads restoring old accounts and tokens, and `15fb064` added pending-memory recovery plus reset controls. The exact tests-only runs48169337649/48169358409 failed only three target SQL assertions per database while Chromium20/20 and cleanup passed. Existing keyboard menu/form submission replaced the quota test's pointer interaction; pointer-layout behavior is not claimed fixed.

Six-line product `9d0859f08deaff98139453e68705b5f6e80992ca` avoids unchanged snapshot writeback and retries over visible external changes, and reloads before explicit reset. Exact push48170778474/PR48170791596 are both completed success:44files per database, smoke120/0,20browser cases, actual cleanup,Compose8/8 and both Docker dialects/restart/lock. Image/release skipped. This preserves demo memory fallback without claiming atomic concurrent writes. Final documentary dual-CI and a separate fresh Pi full review remain integration gates.

Final integration exposed a distinct browser input race. Real events in
`8f0618d`/`48243788015` and `cb42551`/`48245343338` show deferred nickname
focus interrupting account fill. Tests-only `19ff5e349780dc1a4a6ec84ad5c6b583899eca83`
waits for that initial focus, verifies actual form and persisted values, and
retains token expiry/relogin assertions. Push `48246359733` passes 36/36;
PR `48246367013` passes rename but fails eight inherited obsolete selectors.
Merge `83c6422a41c2ebc8185b9c20bc9b7f78cfdd2659` brings exact green main
`ae5f8cdbe2e8edbcd85005e15d0e9a48bb6b268b`/`48253374110`, including the separate
selector repair. Final documentation-head dual CI and fresh review remain
required; external evidence records those exact runs without SHA chasing.
