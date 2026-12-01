# Auction Arena — Product Requirements Document (PRD)

> **Status:** Foundation / Draft v1  
> **Source Context:** [Auction_Arena_Context_for_Antigravity.md](../Auction_Arena_Context_for_Antigravity.md)

---

## 1. Product Vision & Principles

**Auction Arena** is a responsive web application for friends to run private cricket player auctions in real time. Users create private rooms, invite friends via room code or link, configure team budgets and squad rules, curate or generate a player pool, run a live auction (host-controlled or automated), and review final team comparisons, rankings, and awards.

Cricket is the initial sport, while core auction and room concepts are designed cleanly enough to accommodate future sports (such as football or basketball).

### Core Product Principles
1. **Friends-first:** Private rooms for friend groups rather than a public competitive marketplace.
2. **Flexible auction formats:** Support both host-controlled and automated auction modes.
3. **Configurable player pools:** Support manual selection, rule-based automatic generation, and (in a later phase) AI-assisted natural-language selection.
4. **Trustworthy data:** Player identities and career stats must preserve source provenance and represent data completeness honestly.
5. **Real-time correctness:** The server is the single source of truth for bids, timers, budgets, squad limits, and sale state.
6. **Responsive UX:** Usable across desktop and mobile browsers.
7. **Reusable custom pools:** Hosts can save and reuse custom player pools across auctions.
8. **Historical continuity:** Support all-time legends and retired players alongside modern active players.

---

## 2. Established Decisions

| Area | Decision |
|---|---|
| Initial sport | Cricket |
| Future expansion | Extensible architecture for additional sports |
| Audience | Friends playing in private rooms |
| Auction control | Host-controlled and automated modes |
| Platform | Responsive web application (desktop & mobile) |
| Custom player pools | Saved and reusable by hosts |
| Player catalogue | Includes all-time legends and current players |
| Player selection | Manual + automatic generation in MVP; AI-assisted later |
| AI-assisted selection | Translates NL prompts to structured queries; never invents players or stats |
| Data approach | Multi-source CricStats-inspired pipeline with strict provenance and licensing checks |
| Paid cricket APIs | **No paid API dependency** |

---

## 3. Core User Journeys

### 3.1 Room Creation & Joining
- A host creates a private room and receives a room code and shareable invite link.
- Friends join the room with an assigned role (team owner/bidder, co-host if enabled, or optional spectator).
- Only room members may view room state; spectators are strictly read-only.

### 3.2 Auction Configuration
Hosts configure (or start from format templates once defined):
- Auction name and sport/format category (initially Test, ODI, T20I; extensible to franchise/domestic).
- Auction mode: `HOST_CONTROLLED` or `AUTOMATED`.
- Participating teams (team names, owners, count).
- Starting purse/budget per team.
- Squad size constraints (min/max squad size) and minimum reserve budget per remaining empty slot.
- Primary-role quotas (Batter, Bowler, All-rounder, Wicketkeeper).
- Base price defaults/overrides and bid increment schedule.
- Timer duration and anti-snipe extension rules.
- Spectator allowance.

### 3.3 Player Pool Creation, Review & Locking
1. **Automatic generation:** Filter by format, player count, primary-role quotas, countries, eras/career dates, active/retired status, and verification status. Reproducible via saved seed/criteria, returning an explanation of selection criteria.
2. **Manual selection:** Search and filter the canonical catalogue, add/remove players, override base prices if desired, and receive warnings for duplicates or quota violations.
3. **AI-assisted selection (post-MVP):** Convert natural-language requests into structured filters over verified DB records only.
4. **Review & lock:** Host reviews the complete pool, swaps individual players, validates quotas, and locks the pool. Locking creates an **immutable `auction_player_snapshots` record** for every player in the pool so future catalogue updates never alter active or historical auctions.

### 3.4 Live Auction
- Displays current player card, format-relevant stats with coverage indicators, current highest bid/bidder, server-derived countdown timer, and all teams' remaining budgets and role compositions.
- **Host-controlled mode:** Host controls player progression, pause/resume, skip, mark unsold, and exceptional interventions.
- **Automated mode:** System advances players and manages timers automatically per configured rules (exact bidder automation behavior pending product confirmation).
- Server rejects invalid bids with clear, user-readable reasons (insufficient purse, cannot meet min squad size, max role quota reached, duplicate/stale bid, unauthorized role).
- Reconnecting participants receive an authoritative state snapshot and missed events.

### 3.5 Auction Completion & Results
- Final squads per team, remaining purse, and role quota compliance.
- Sold and unsold player logs.
- Team comparisons and transparent, configurable team ratings/rankings (scoring criteria explicitly explained, never presented as objective truth).
- Awards (e.g., Best Bargain, Strongest Batting Lineup, Best Bowling Attack).
- Shareable summary link/view.

---

## 4. Phased Roadmap & Dependencies

| Phase | Scope | Dependencies |
|---|---|---|
| **Phase 0: Requirements & Foundation Docs** | Confirm open scope questions; finalize PRD, architecture, data dictionary, licensing policy, initial Prisma schema, and monorepo skeleton. | None |
| **Phase 1: Core Infrastructure** | Set up Next.js app, Node/TypeScript + Socket.IO server, PostgreSQL + Prisma migrations, shared Zod/TS contracts, and test runners. | Phase 0 |
| **Phase 2: Data Foundation** | Build Cricsheet PoC importer, People Register identity matching, provenance/source tables, deterministic stats engine, quality checks, and initial verified seed. | Phase 0 |
| **Phase 3: Rooms, Config & Pools** | Auth/guest identity (per Phase 0 decision), room creation/joining, team & rule configuration, manual + automatic pool builder, saved custom pools, immutable pool locking. | Phase 1, Phase 2 |
| **Phase 4: Live Auction Engine** | Server-authoritative bidding transactions, deadline timers, host controls, automated progression, event persistence, reconnect catch-up, responsive auction room UI. | Phase 3 |
| **Phase 5: Results & Analytics** | Post-auction squad summaries, transparent scoring/rankings, awards, shareable summary views. | Phase 4 |
| **Phase 6: Catalogue Expansion & AI** | Additional formats/competitions (subject to confirmed scope & licensing), scheduled GitHub Actions data refreshes, conflict review UI, AI-assisted NL pool builder. | Phase 2, Phase 5 |

---

## 5. Confirmed Phase 0 Decisions

The product owner confirmed the following scope and MVP product decisions:

1. **Initial player/competition scope:** **International + Franchise** (domestic cricket deferred to a later phase; schema retains full `Competition` / `Format` support).
2. **Gender coverage:** **Men's cricket** initially (schema keeps `GenderCategory` so women's cricket can be added cleanly later).
3. **Domestic cricket timing:** Deferred to a post-v1 expansion phase.
4. **Automated auction mode:** Supports **both** automated player progression/timer with human bidders **and** optional computer-controlled simulated bot teams.
5. **Room participation & auth:** **Room-code guest access** (participants join with a room code / invite link and display name via a guest session token; no mandatory account registration in MVP).
6. **Initial playable auction formats:** **Test, ODI, and T20I** available from v1 (with Franchise T20 supported in the data scope).
7. **Auction rules:** **Full manual host configuration** in v1 (hosts configure purse, squad limits, role quotas, base prices, increments, and timers explicitly).
8. **Player images:** **Neutral placeholders** initially (with `player_images` licensing fields retained for future licensed assets).

1. **Initial player/competition scope:** International only vs. International + Franchise vs. International + Franchise + Domestic?
2. **Gender coverage:** Men's and women's cricket in v1, or men's first and women's later?
3. **Domestic cricket timing:** Include in initial release or defer to a later phase?
4. **Automated auction definition:** Automated timer/player progression with human bidders only, or computer-controlled simulated bidders as well?
5. **Room participation & auth:** Account-based users only, room-code guest access, or hybrid?
6. **Initial playable auction format:** Test-first (matching initial data prototype), or Test + ODI + T20I in the first playable version?
7. **Auction rule defaults:** Should hosts configure all quotas/purses manually, or also have curated format templates?
8. **Player images:** Licensed images, user-provided images, or neutral placeholders initially?
