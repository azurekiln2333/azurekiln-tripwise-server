# Currency contract research

Checked 2026-12-08 against main `02351b85e616f8d1a7cc2fc3a848e4a2f7f2437f`. Planning evidence only; no currency feature or provider setting is implemented.

## Existing monetary consumers

| Consumer | Current behavior | Compatibility consequence |
|---|---|---|
| `src/routes/trips.js:92`, `:184`, `:354` | Budget/expense input uses `Number(...)`; positive finite values are accepted. Expense records contain `id`, `title`, `amount`, `category`. | Preserve old requests and field meaning. A new strict decimal input contract must be additive, not silently applied to all legacy requests. |
| `src/routes/catalog.js:79` | Statistics sum `expense.amount` across every trip. | Reinterpreting that field in each trip's chosen currency would make the existing cross-trip total meaningless. |
| `web/assets/app.js:847`, `:988`, `:1184`, `:1273` | Overview, progress, budget/category totals and per-member averages use the same amount field and CNY display. | Audit every consumer, not just the expense form. Preserve the existing budget/category/member views. |
| `web/assets/api.js:985`, `:1051`, `:1150`, `:1259` | Demo budget, expense and statistics paths mirror server numeric fields. | The demo contract must change in the same scoped feature; remote failures cannot select demo rates. |
| `web/assets/share.js:75` | The explicit public snapshot may contain the selected budget; expense details are excluded. | Never broaden public sharing to original amounts, allocations or private expense metadata. Existing budget units must remain interpretable. |
| `src/routes/trips.js:51` | Existing maximum trip document size is 4 MiB. | Conversion metadata counts toward the actual candidate document size before live mutation. |

Legacy positive numbers currently include exponent notation and more fractional digits than a currency's minor unit. Their previous acceptance is not evidence that new currency inputs should use the same parsing. Likewise, new rounding rules are not permission to rewrite saved legacy values on read or startup.

## Primary-source checks

Official ISO 4217 maintenance data was retrieved from SIX:
`https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml`.
The retrieved list identifies its publication date as **2026-09-17**. Selected entries establish these minor-unit scales:

| Scale | Checked codes |
|---|---|
| 0 | JPY, KRW |
| 2 | CNY, USD, EUR, GBP, HKD, SGD, AUD, CAD, CHF, THB |
| 3 | BHD, KWD, OMR, TND |

These are checked examples, not the application's final supported-currency list. The implementation needs a versioned finite catalogue; provider presence alone is not validation of a currency code or its scale.

Frankfurter's current official documentation at `https://frankfurter.dev/` describes v2 reference rates, pair lookup and dated results. Default rates blend sources; provider-specific endpoints are distinct. Values are reference observations rather than live payment quotes. Supported currency metadata and minor-unit data are separate inputs. The app must store the applied rate/date instead of recomputing historical expenses when a provider revises a rate.

Read-only probes of `/v2/rate/usd/cny` and `/v2/currency/kwd` confirmed a pair response with `date`, `base`, `quote`, numeric `rate`, and a currency response with provider coverage but no minor-unit field. The probes are shape evidence, never a rate to hardcode or a guaranteed future coverage list. Provider selection, endpoint validation, cache bounds and licensing review remain part of the final adapter design.

Retrieved copies and request/byte hashes are preserved outside the repository under `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/travel-currency-research/`. No provider response or dependency was committed.

## Required design decisions before implementation

1. Define separate original/base/legacy projections. Existing `expense.amount`, `trip.budget` and aggregate statistics must retain their CNY meaning for old clients. A selectable trip base cannot simply relabel those numbers. Bind request/response fields, persisted units, same-currency handling and old-client writes into a foreign-base trip before coding.
2. Bind the base-currency lifecycle. Changing it must not silently reprice prior expense or allocation history; specify either an explicit conversion operation or a precise, documented restriction. T02 settlement must consume a stable base amount.
3. Define decimal text grammar, input bounds, minor-unit integer bounds and rounding mode. Use exact integer/rational arithmetic for conversion; do not base correctness on `amount * rate` followed by binary floating-point rounding. Specify how the provider's numeric decimal is normalized and stored.
4. Specify quote identity and acceptance. A save must apply the same dated conversion the user reviewed, or explicitly request confirmation of a changed quote. Bind quote to pair/provider configuration and expiry; never trust a client-supplied converted total.
5. Define persisted versus process-local cache ownership, refresh/stale/no-cache outcomes, size/age limits and configuration-change invalidation. Same-currency saves must work without the provider. A failed provider call cannot fabricate a conversion or erase a valid historical rate.
6. Recheck ownership/authorization and the candidate document after every provider await. Handle concurrent expense changes/deletion without resurrecting a trip or overwriting a newer record. Preserve commit-before-response and exact user isolation.
7. Specify backwards-compatible statistics, category totals, budget comparisons, demo storage migration and public budget output. Document how legacy records without new metadata are displayed without rewriting them.

These are technical contract gaps to resolve in `design.md`, not implemented behavior or approval evidence. Implementation remains sequenced after the active integrations and accepted baseline repairs.

## Regression requirements derived from the evidence

- Old CNY requests, fractional/exponent legacy records and cross-trip statistics retain their previous interpretation; refresh/restart never reprices history.
- Independent expected minor-unit results for 0/2/3-digit currencies, exact half-way rounding, very small rates, large accepted amounts and overflow rejection. Sum already-rounded saved base amounts; never reconvert an aggregate using today's rate.
- Wrong pair/date/unknown currency, nonpositive/nonfinite rate, changed provider configuration, malformed/oversized response, timeout, stale cache and no-cache failure have distinct tested results.
- Two users, deleted trip and concurrent additions while a provider response is gated; failure leaves the original trip and SQL rows unchanged.
- Server/demo parity and four browser projects retain all budget/category/list/delete/member/share actions while showing original/base amounts and source date.
