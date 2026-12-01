# Active original-family regression snapshot

Captured at `2026-11-30T16:07:13.424975+00:00` (UTC), read-only, from the public indexer's REST facade:

- `positions.json`: https://api.frankencoin.com/positions/list — all 281 reported positions, not a BOSS-only reconstruction. Contains original/clone/parent links and raw integer monetary values.
- `stats.json`: https://api.frankencoin.com/ecosystem/collateral/stats — historical aggregates for reproducing the erroneous limit preference.
- `metadata.json`: capture timestamp and source URLs.
- `independent-totals.json`: independent Python `Decimal` calculations for all 36 position-backed assets, generated without importing application code:

  ```sh
  python scripts/verify-active-families.py > test/fixtures/active-families/independent-totals.json
  ```

SHA-256 of saved payloads (JSON pretty-printed, values unchanged):

- positions: `12215254cbdd594a67930a6b79f6f4edd69a820d1064260402a8363f51714aff`
- stats: `55f7092d4da465b5fe9c0c6393c15c130b9d271034923f62b4a4611ad3204e87`

## BOSS independently calculated figures (ZCHF)

| Field | Exact value |
| --- | ---: |
| Active-original family limit | 7,500,000 |
| Gross current minted | 3,981,969 |
| Reserve requirement | 1,592,787.6 |
| Outside reserve / withdrawable before fees | 2,389,181.4 |
| Remaining limit | 3,518,031 |

Three active original limits are 2,500,000 (`0xb8D88407AA1F323ECFacfa5F9C47f2729f9Fa5e9`), 1,000,000 (`0x9FaBcDf8bc542B44569Dd66c2c408636297D6f7e`), and 4,000,000 (`0xAB4F88DcF518dF5544C692088Bf6E754043967a9`). Their minted amounts are 2,500,000, 1,000,000, and 399,999; the last family also has an active clone with 81,970 minted. All four active positions require 40% reserve.

The historical stats limit is 9,500,000. The retired `0x44Bfc2a260f091f8365ba8b240cD9491903467b9` family contributes the unwanted extra 2,000,000 to that aggregate. Address `0x88349ccd4d45d00e8aaab64259fa3f798da51680` is a **closed clone** of that original in the actual feed, not an original itself. Both are excluded from active totals and retained only in labelled inactive history.

## Lifecycle and limit semantics inspected

Pinned contract source revision: `8b4c4ab67bb361b91d58c474b87f4608fc4c0566` of Frankencoin-ZCHF/Frankencoin:

- [PositionV2.sol](https://github.com/Frankencoin-ZCHF/Frankencoin/blob/8b4c4ab67bb361b91d58c474b87f4608fc4c0566/contracts/minting/v2/PositionV2.sol): `original` is immutable, unlike the clone's immediate parent. `alive` rejects at `block.timestamp >= expiration`; `isClosed` is separate from expiration. The original's `limit` is family-wide. `availableForMinting` is `limit - totalMinted` on the original; `availableForClones` also subtracts capacity reserved for unused original collateral potential, so neither clone field should be summed to obtain family limits. `getUsableMint(..., false)` subtracts the retained-reserve share without fees.
- [PositionV1.sol](https://github.com/Frankencoin-ZCHF/Frankencoin/blob/8b4c4ab67bb361b91d58c474b87f4608fc4c0566/contracts/minting/v1/PositionV1.sol): expiration uses the same exclusive boundary; closure is eternal cooldown; `getUsableMint(..., false)` uses the same reserve formula. The original's live indexed `limitForClones` is used, not a proposed assessment amount.

Active monitoring is a lifecycle-scoped view of what is outstanding now. Every open, unexpired position counts, including a clone whose original has since been **closed**: closing empties that one position, and the feed's `availableForClones` on a closed original still equals its limit minus the open clones' debt (DQTS, LsETH, WBTC, WETH in this snapshot, 8.4M ZCHF together). Such a family's limit is counted once while it has an open member and dropped once it has none (the retired BOSS family above). Denied, expired, archived and not-yet-started originals end the whole family. Temporary cooldown/challenge conditions do not make a family historical. Missing/cyclic ancestry is excluded and flagged incomplete. A collateral that the aggregate reports but the feed does not list at all keeps the aggregate's figures, flagged as divergent. Stablecoin bridges retain their contract-authoritative figures.
