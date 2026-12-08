# Settlement arithmetic and exact-search contract

Planning evidence, 2026-12-08, inspected against product baseline `b081dcd8d60cb78945d21c7475e6068854a95056`. This document does not claim an implemented feature, passing tests or review approval. T01 must first deliver the immutable base-currency amount contract; T02 must bind the exact wire fields in its final design before implementation.

## Existing behavior to preserve

`src/routes/trips.js` stores expenses as id/title/amount/category and deletes the complete expense record; members remain a trimmed `string[]`. `web/assets/app.js` has the budget, category breakdown, expense list/delete and member add/remove controls, with a per-member average derived from the existing CNY total. The SQL trip row serializes the whole document through `src/store/rows.js`; no separate settlement table exists. `web/assets/share.js` explicitly excludes expense details and members from public snapshots.

Do not reinterpret a member's array index or display name as a stable identity. Duplicate names, list replacement and name edits cannot transfer historical debt to a different person. Add explicit stable participant IDs, retain historical display names for retired participants, and keep the existing member list/API usable. Old member-list writes must not guess a correspondence or rewrite existing allocations. Public snapshot exports remain unchanged.

## Money boundary

The settlement calculator consumes immutable amounts already expressed in one trip base currency. It does not fetch rates or convert history. T01 must supply a currency code, minor-unit scale and canonical nonnegative integer amount for each allocated expense. Existing legacy `expense.amount` remains CNY; it cannot be relabeled as a foreign trip base or silently rounded into an allocation.

Use decimal integer strings at JSON/storage boundaries and `BigInt` inside exact arithmetic. Each new allocation amount must fit T01's published bound. Accumulated balances may exceed one expense's bound and must still be exact. Reject unsupported currency/scale, noninteger minor strings, negative shares, duplicate participant IDs and mixed-base allocations before mutation. Do not use binary floating point to establish equality of shares or zero balances.

ECMA-262's JSON serialization algorithm throws when it reaches a BigInt; explicit decimal-string conversion is necessary. Primary source checked on 2026-12-08: ECMA-262, section 25.5.2.2, `https://tc39.es/ecma262/multipage/structured-data.html`. This is a serialization constraint, not a reason to change the existing numeric legacy API.

An equal split of amount A across k distinct selected participants uses q = A / k and r = A % k in integer arithmetic. Assign q + 1 to the first r participant IDs in a documented deterministic order and q to the rest. Order by stable ID, not mutable name or the current member-list order. Explicit splits permit zero shares but require at least one positive share and a total exactly equal to A. Payer selection is independent of recipients; a payer need not receive a share. Persist the resulting shares so later participant edits or display ordering never change them.

An old expense without an allocation remains unallocated. Display its count and total separately and exclude it from debt balances. Assigning it requires explicit payer/participants and an exact compatible base amount. No default payer or guessed historical exchange rate is allowed.

## Balances and transfer semantics

For each allocated expense, add its amount to the payer's balance and subtract each participant's share. A positive balance is money to receive; a negative balance is money to pay. Sum of all balances must be exactly zero. An expense deletion removes exactly its allocation's contribution. Participant retirement does not remove a balance or historical identity.

Settlement output is a proposal only: a list of `{fromParticipantId, toParticipantId, amountMinor}` in one base currency. Amounts are positive canonical integer strings. Applying every transfer to the computed balances must leave every balance zero, with no unknown IDs, self-transfer or duplicate identical edge. The UI never records a real payment, changes an expense or claims funds moved when displaying a proposal.

The objective is minimum number of transfers, without fees, payment limits, forbidden payer/payee pairs or currency conversions. Those constraints would be a different optimization problem and are outside this child. Every displayed minimum claim must state which bounded input was solved exactly.

## Bounded exact algorithm

For at most **16 nonzero balances**, compute the exact minimum using subset dynamic programming. Zero balances are removed before counting. Sort the remaining participant IDs for deterministic indexing; retain each signed BigInt balance.

For a subset S, let sum(S) be its signed sum and g(S) the greatest number of zero-sum groups that can be closed in an ordering of S. Start g(empty) = 0. For each nonempty subset:

`g(S) = max over i in S of g(S without i) + (sum(S) == 0 ? 1 : 0)`.

Store a deterministic predecessor for reconstruction. Reconstruct the chosen ordering from the full set; split it whenever its running sum becomes zero. Match debtors and creditors within each reconstructed group, transferring the smaller outstanding absolute balance each step. Use stable-ID tie-breaking. These operations never involve money outside the selected group.

Correctness argument to retain with tests: each connected component of any valid settlement transfer graph must sum to zero, and a component containing m nonzero participants needs at least m - 1 edges. If the maximum number of disjoint zero-sum groups is G, every plan needs at least N - G transfers. Ordering each group consecutively proves that the dynamic program can count all G groups; conversely every counted zero prefix defines a disjoint zero-sum group. Settling each reconstructed group takes at most m - 1 transfers, reaching N - G. The claim relies on the unrestricted transfer semantics above.

The complete search has 2^N subset states and at most N * 2^N predecessor transitions, at N = 16 no more than 65,536 states and 1,048,576 transitions. Report the actual visited counts in tests. No time-based early exit may return `optimal: true`. Use a pure calculation module shared by server/demo as feasible under the existing CommonJS/static frontend architecture; do not move the only implementation into tests.

For more than 16 nonzero balances, use a deterministic debtor/creditor matching proposal with at most N - 1 transfers and return `optimal: false`, method and threshold metadata. UI wording is “转账建议”; never call this result “最少转账”. It remains a valid balancing proposal and must pass the same conservation checks. Inputs with no nonzero balances return an empty exact plan.

## Independent validation before delivery

- Arithmetic fixtures: one cent among three people, zero shares, payer excluded, duplicate names with distinct IDs, retired participant balances, and 0/2/3 minor-unit scales. Assert exact integer totals and persisted allocation stability through reload.
- Construct an independent exhaustive transfer search for small bounded balance vectors; compare the dynamic-program optimum to that oracle. Do not validate optimality only by rerunning the same recurrence. Include several disjoint zero-sum groups and a case where a greedy order uses more transfers than an exact plan.
- Metamorphic checks: participant renaming/input permutation do not change balance or optimal count; scaling every balance by the same positive integer preserves minimum count; adding a zero-balance participant changes neither count nor proposal value; adding then deleting one allocation restores the prior state.
- Boundary checks: 16/17 nonzero balances select exact/heuristic paths correctly, all proposals settle every balance, actual state counts stay within bounds, decimal strings beyond Number's safe range remain exact, and malformed/mixed-currency input causes no state change.
- Real SQL/API regressions: owner isolation, lost-update protection, expense deletion, participant rename/retirement, invalid split rollback and restart on both dialects. Exact route/revision shapes remain a prerequisite for the final design.
- Four browser projects: record an explicit payer and shares, reload, see who owes whom, retire/rename a participant without losing historical amounts, and preserve the budget/category/member/expense-delete controls in server and explicit demo modes. Public share payloads contain no participants, allocations or debt balances.

Tests, benchmark of the bounded calculator and browser validation run only in GitHub Actions. Fresh Pi full-repository/final-diff review, exact-head dual CI and reviewed main integration remain mandatory. This research closes the arithmetic/optimality question; stable participant and mutation wire contracts still belong in T02's final design after T01.
