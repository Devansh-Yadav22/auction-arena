# Auction Arena — Configurable Auction Rules Specification

> **Status:** Foundation / Draft v1  
> **Scope:** Pure rule definitions enforced server-side in `packages/auction-engine`.

---

## 1. Configurable Rule Parameters

Every auction stores its rules explicitly in `auction_rules` rather than relying on hard-coded cricket constants:

- **`startingPurse`:** Initial budget allocated to each participating team.
- **`minSquadSize` / `maxSquadSize`:** Required minimum and allowed maximum number of players per squad.
- **`roleQuotasJson`:** Map from primary role code (`BATTER`, `BOWLER`, `ALL_ROUNDER`, `WICKETKEEPER`, or future sport roles) to `{ min, max }`.
- **`defaultBasePrice`:** Default opening bid when a player does not specify a pool override.
- **`bidIncrementRulesJson`:** Fixed increment or tiered price-band increments (e.g., `0..10M -> +0.5M`, `10M+ -> +1M`).
- **`minReservePerEmptySlot`:** Minimum purse a team must retain for each remaining empty slot required to reach `minSquadSize`.
- **`timerSeconds` & `antiSnipeWindowSeconds` / `antiSnipeExtendSeconds`:** Server-authoritative countdown and optional deadline extension on late bids.
- **`preventInvalidRoleBids`:** When enabled, blocks bids that would make remaining `roleQuotasJson` minimums impossible to satisfy within `maxSquadSize`.
- **`enableBotBidders`:** When enabled in `AUTOMATED` mode, computer-controlled teams (`isBot = true`) evaluate lot value deterministically against the exact same purse, reserve, and quota invariants as human participants.

---

## 2. Primary-Role Quota Principle

- Role quotas are evaluated **exclusively on `primaryRoleSnapshot`**.
- Secondary capabilities (e.g., part-time bowler, backup wicketkeeper) inform search and post-auction analytics, but never satisfy or consume multiple quota buckets.

---

## 3. Bid Validation Invariants (Server-Authoritative)

A bid `amount` by `team` on `lot` is accepted **only if all** hold:
1. Caller is an authenticated/authorized `PARTICIPANT` (or `HOST` owning a team), never a `SPECTATOR`.
2. `lot.status === 'ACTIVE'` and `serverNow <= auction.lotEndsAtUtc`.
3. `team` is not already the highest bidder (unless explicitly allowed, default: disallowed).
4. If `lot.currentHighestBid === null`, `amount >= lot.basePrice`; otherwise `amount >= lot.currentHighestBid + requiredIncrement(lot.currentHighestBid)`.
5. `team.squadCount < rules.maxSquadSize`.
6. **Budget & Reserve Check:**
   $$\text{remainingAfterBid} = \text{team.remainingPurse} - \text{amount} \ge \max(0, (\text{rules.minSquadSize} - (\text{team.squadCount} + 1))) \times \text{rules.minReservePerEmptySlot}$$
7. **Quota Feasibility Check (when `preventInvalidRoleBids` is true):**
   - Adding this player does not exceed `roleQuotas[player.primaryRole].max`.
   - Remaining open slots after adding this player (`rules.maxSquadSize - (team.squadCount + 1)`) are still sufficient to cover the sum of all unfulfilled `roleQuotas[r].min` deficits across all primary roles.

Rejections must return a structured reason code and human-readable message (e.g., `INSUFFICIENT_PURSE_FOR_MIN_SQUAD`, `ROLE_QUOTA_MAX_REACHED`, `LOT_EXPIRED`).
