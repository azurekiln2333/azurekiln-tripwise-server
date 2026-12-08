# Demo account rename and request cache repair — 2026-12-09

PR24, fix/tw-demo-rename; baseline ef199466720b06330c765e146b32615ee67c3ab0.

Capture the normalized account change before Object.assign, then revoke the affected user's old credentials. Reload shared demo data at each synchronous request dispatch boundary after simulated latency, preventing an already-open client from restoring revoked credentials. User explicitly approved only this shared request-cache expansion. Remote requests, UI and token formats are unchanged.

Two genuine red stages: 3d0c156 push48146106461/PR48146292120 for alias-based rename, then fe32303 push48150739459/PR48150752066 for independent open-client cache writeback. f7ffc1cb had one green push and one red PR; it is not claimed dual-green. Cancelled da3acb6 runs are not acceptance evidence. Final code 888ccf6882dc7c8515943588c430bc1e836253e5 passes push48154688086/PR48154700938:44 files per database,120/0 smoke,16 browser scenarios, actual cleanup,Compose8/8 and both SQL runtime/restart/lock. Tests were retained through the cache fix.

Raw evidence lives externally under the task handoff demo-rename directory. Final documentation-head CI and another fresh independent Pi full-repository/diff review remain required. This records implementation, not review approval. No local test/build/install/browser execution and no existing PR body/comment changes.
