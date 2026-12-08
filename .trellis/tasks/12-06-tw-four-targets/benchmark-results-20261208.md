# B speed benchmark results

Run 48033828127 completed success for PostgreSQL and MySQL on 2026-12-08. Before: 9a8044c2b023f0ed39799cbfc2c156841f4b022c. After: 2805d37102a88dacd86491a52b2e68528095eac2. Three independent rounds for each revision and database, same measurement scripts/fixture/runner within each database job. Measurements ran only in GitHub Actions.

## Interpretation

Async password hashing removes main-thread blocking during the 16-worker login storm. Health p50 factors are 1528.45x (PostgreSQL) and 1592.11x (MySQL); login throughput factors are 2.29x and 2.49x. This is not a universal application speedup: 100k-trip read p50 factors are 0.99x and 1.01x, and write p50 is 0.99x and 1.00x. The PostgreSQL scale-read p99 increased from 2.408ms to 5.324ms (factor0.45x); this unfavorable observation is retained.

Values below are medians across three rounds, not statistical confidence intervals. Latency factors are before/after; throughput factors are after/before. Factors use unrounded raw metrics, so dividing displayed three-decimal values can differ. SQL commit time is included in HTTP writes/login; store verification is disabled only for measurement and remains enabled in correctness CI.

| Metric | Before | After | Factor | Rounds |
|---|---:|---:|---:|---:|
| health.c32.p50 (mysql) | 7.682 ms | 7.611 ms | 1.01x | 3 |
| health.c32.p99 (mysql) | 20.476 ms | 19.280 ms | 1.06x | 3 |
| health.c32.throughput (mysql) | 3634.818 ops/s | 3649.986 ops/s | 1.00x | 3 |
| trips.small.c32.p50 (mysql) | 7.069 ms | 6.904 ms | 1.02x | 3 |
| trips.small.c32.p99 (mysql) | 14.832 ms | 15.219 ms | 0.97x | 3 |
| trips.small.c32.throughput (mysql) | 3984.156 ops/s | 4114.180 ops/s | 1.03x | 3 |
| write.small.c32.p50 (mysql) | 44.091 ms | 42.723 ms | 1.03x | 3 |
| write.small.c32.p99 (mysql) | 63.388 ms | 55.924 ms | 1.13x | 3 |
| write.small.c32.throughput (mysql) | 728.770 ops/s | 754.775 ops/s | 1.04x | 3 |
| static.c32.p50 (mysql) | 9.219 ms | 8.621 ms | 1.07x | 3 |
| static.c32.p99 (mysql) | 16.790 ms | 16.706 ms | 1.00x | 3 |
| static.c32.throughput (mysql) | 3291.134 ops/s | 3445.593 ops/s | 1.05x | 3 |
| health.idle.p50 (mysql) | 0.342 ms | 0.336 ms | 1.02x | 3 |
| health.idle.p99 (mysql) | 1.570 ms | 1.570 ms | 1.00x | 3 |
| health.login_storm.p50 (mysql) | 694.128 ms | 0.436 ms | 1592.11x | 3 |
| health.login_storm.p99 (mysql) | 1346.896 ms | 16.177 ms | 83.26x | 3 |
| login.throughput (mysql) | 24.044 ops/s | 59.952 ops/s | 2.49x | 3 |
| startup.scale (mysql) | 721.876 ms | 699.789 ms | 1.03x | 3 |
| trips.scale.p50 (mysql) | 2.323 ms | 2.293 ms | 1.01x | 3 |
| trips.scale.p99 (mysql) | 3.839 ms | 3.405 ms | 1.13x | 3 |
| trips.scale.throughput (mysql) | 420.383 ops/s | 425.923 ops/s | 1.01x | 3 |
| write.scale.p50 (mysql) | 1.870 ms | 1.868 ms | 1.00x | 3 |
| write.scale.p99 (mysql) | 7.921 ms | 7.337 ms | 1.08x | 3 |
| write.scale.throughput (mysql) | 476.767 ops/s | 496.458 ops/s | 1.04x | 3 |
| health.c32.p50 (postgres) | 4.068 ms | 4.138 ms | 0.98x | 3 |
| health.c32.p99 (postgres) | 15.139 ms | 15.998 ms | 0.95x | 3 |
| health.c32.throughput (postgres) | 6291.545 ops/s | 6363.196 ops/s | 1.01x | 3 |
| trips.small.c32.p50 (postgres) | 5.068 ms | 3.394 ms | 1.49x | 3 |
| trips.small.c32.p99 (postgres) | 12.999 ms | 11.069 ms | 1.17x | 3 |
| trips.small.c32.throughput (postgres) | 6221.357 ops/s | 7305.970 ops/s | 1.17x | 3 |
| write.small.c32.p50 (postgres) | 19.953 ms | 19.953 ms | 1.00x | 3 |
| write.small.c32.p99 (postgres) | 31.292 ms | 30.716 ms | 1.02x | 3 |
| write.small.c32.throughput (postgres) | 1649.824 ops/s | 1623.957 ops/s | 0.98x | 3 |
| static.c32.p50 (postgres) | 3.986 ms | 4.357 ms | 0.91x | 3 |
| static.c32.p99 (postgres) | 11.261 ms | 12.298 ms | 0.92x | 3 |
| static.c32.throughput (postgres) | 6729.096 ops/s | 6545.885 ops/s | 0.97x | 3 |
| health.idle.p50 (postgres) | 0.132 ms | 0.130 ms | 1.01x | 3 |
| health.idle.p99 (postgres) | 0.830 ms | 0.814 ms | 1.02x | 3 |
| health.login_storm.p50 (postgres) | 407.552 ms | 0.267 ms | 1528.45x | 3 |
| health.login_storm.p99 (postgres) | 599.244 ms | 9.775 ms | 61.31x | 3 |
| login.throughput (postgres) | 39.103 ops/s | 89.634 ops/s | 2.29x | 3 |
| startup.scale (postgres) | 364.181 ms | 359.855 ms | 1.01x | 3 |
| trips.scale.p50 (postgres) | 1.791 ms | 1.800 ms | 0.99x | 3 |
| trips.scale.p99 (postgres) | 2.408 ms | 5.324 ms | 0.45x | 3 |
| trips.scale.throughput (postgres) | 548.176 ops/s | 545.994 ops/s | 1.00x | 3 |
| write.scale.p50 (postgres) | 1.189 ms | 1.206 ms | 0.99x | 3 |
| write.scale.p99 (postgres) | 4.458 ms | 2.926 ms | 1.52x | 3 |
| write.scale.throughput (postgres) | 766.963 ops/s | 805.926 ops/s | 1.05x | 3 |

## Correctness, timing and integration evidence

Fresh full-repository PR17 review of b7c5f910ea6d8e60cece3fc16778fcfc1ef2383e: NO BUGS, reviewer session01a254f7-078a-775c-b1d5-6e225366d650; coordinator independently audited zero assistant model errors. Final feature push48004349010/PR48004358353 success. No-ff main merge2805d37102a88dacd86491a52b2e68528095eac2; main CI48032754605 PostgreSQL/MySQL/Chromium/docker-smoke/image success, release conditionally skipped.

Regular test-job wall times include setup/container/checkout/installation and differ in test coverage: baseline CI47963131899 PostgreSQL89s/MySQL113s; integrated CI48032754605 PostgreSQL109s/MySQL122s. These are separate-job observations, not a measured CI acceleration or matched benchmark.

Raw log: external Temp handoff bench-48033828127.log. The workflow preserves before/after metric artifacts for each database. Full report output and revision/workload/repeat validations completed successfully; no local benchmark was executed.

PR17 is MERGED. The speed worktree was moved with git worktree move into Temp/ARecyclerBin; its files, pointer and registration metadata were preserved there. Only merged feat/tw-speed local/remote refs were deleted after exact-main CI success.

This completes the B measurement/integration evidence. It does not mark E/C/D/G, baseline repairs or the parent task complete.
