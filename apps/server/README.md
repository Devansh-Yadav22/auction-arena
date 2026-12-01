# Auction Arena Server (`apps/server`)

Node.js (TypeScript) REST API + Socket.IO authoritative real-time auction server.

Planned modules (Phase 1, 3–4):
- Room membership & role-based permissions (`HOST`, `CO_HOST`, `PARTICIPANT`, `SPECTATOR`)
- Atomic, serialized, idempotent bid validation and settlement via PostgreSQL + Prisma
- Server-authoritative UTC lot deadlines and reconnect event replay (`auction_events`)
