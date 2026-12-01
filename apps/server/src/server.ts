import http from "node:http";
import cors from "cors";
import express from "express";
import { PrismaClient } from "@prisma/client";
import { Server as SocketIOServer } from "socket.io";
import {
  CatalogueSyncRequestSchema,
  CreateAuctionRequestSchema,
  CreatePoolRequestSchema,
  CreateRoomRequestSchema,
  GeneratePoolRequestSchema,
  HostControlRequestSchema,
  JoinRoomRequestSchema,
  NlPoolPromptRequestSchema,
  PlaceBidPayloadSchema,
  PlayerSearchQuerySchema,
  ResolveIdentityReviewRequestSchema,
  SOCKET_EVENTS,
  ScoringWeightsSchema,
} from "@auction-arena/shared";
import {
  AuctionManager,
  InMemoryAuctionStore,
  type AuctionStore,
} from "./auction/AuctionManager.js";
import { AutomatedAuctionRunner } from "./auction/AutomatedRunner.js";
import { PrismaAuctionStore } from "./auction/PrismaAuctionStore.js";
import { CatalogueService } from "./catalogue/CatalogueService.js";
import { CatalogueSyncService } from "./catalogue/CatalogueSyncService.js";
import type { ServerConfig } from "./config.js";

export function createAppServer(config: ServerConfig, customStore?: AuctionStore) {
  const app = express();
  app.use(cors({ origin: config.CORS_ORIGIN }));
  app.use(express.json());

  let prisma: PrismaClient | null = null;
  let store: AuctionStore;
  if (customStore) {
    store = customStore;
  } else if (config.DATABASE_URL) {
    prisma = new PrismaClient();
    store = new PrismaAuctionStore(prisma);
  } else {
    store = new InMemoryAuctionStore();
  }

  const manager = new AuctionManager(store);
  const catalogue = prisma ? new CatalogueService(prisma) : null;
  const catalogueSync =
    prisma && config.DATABASE_URL
      ? new CatalogueSyncService(prisma, config.DATABASE_URL)
      : null;

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: config.CORS_ORIGIN },
  });
  const automatedRunner = new AutomatedAuctionRunner(manager, io);

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "auction-arena-server",
      storage: prisma ? "postgresql" : "in-memory",
    });
  });

  app.post("/api/rooms", async (req, res) => {
    const parsed = CreateRoomRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    const session = await manager.createRoom(parsed.data);
    res.status(201).json(session);
  });

  app.post("/api/rooms/join", async (req, res) => {
    const parsed = JoinRoomRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const session = await manager.joinRoom(parsed.data);
      const details = await manager.getRoomDetails(session.roomCode);
      if (details) {
        io.to(`room:${session.roomCode}`).emit(SOCKET_EVENTS.ROOM_STATE, details);
      }
      res.json(session);
    } catch (error) {
      res.status(404).json({
        error: "ROOM_NOT_FOUND",
        message: error instanceof Error ? error.message : "Room not found",
      });
    }
  });

  app.get("/api/rooms/:roomCode", async (req, res) => {
    const details = await manager.getRoomDetails(req.params.roomCode);
    if (!details) {
      res.status(404).json({ error: "ROOM_NOT_FOUND" });
      return;
    }
    res.json(details);
  });

  app.get("/api/players", async (req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const parsed = PlayerSearchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_QUERY", details: parsed.error.flatten() });
      return;
    }
    const players = await catalogue.searchPlayers(parsed.data);
    res.json({ players });
  });

  app.get("/api/pools", async (req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const ownerUserId =
      typeof req.query.ownerUserId === "string" ? req.query.ownerUserId : undefined;
    const pools = await catalogue.listPools(ownerUserId);
    res.json({ pools });
  });

  app.post("/api/pools", async (req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const parsed = CreatePoolRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const pool = await catalogue.createPool(parsed.data);
      res.status(201).json(pool);
    } catch (error) {
      res.status(400).json({
        error: "POOL_CREATION_FAILED",
        message: error instanceof Error ? error.message : "Failed to create pool",
      });
    }
  });

  app.post("/api/pools/generate", async (req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const parsed = GeneratePoolRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const pool = await catalogue.generatePool(parsed.data);
      res.status(201).json(pool);
    } catch (error) {
      res.status(400).json({
        error: "POOL_GENERATION_FAILED",
        message: error instanceof Error ? error.message : "Failed to generate pool",
      });
    }
  });

  app.post("/api/pools/nl-preview", async (req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const parsed = NlPoolPromptRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    const preview = await catalogue.previewNlPool(parsed.data);
    res.json(preview);
  });

  app.get("/api/admin/identity-reviews", async (_req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const items = await catalogue.listIdentityReviews("PENDING");
    res.json({ items });
  });

  app.post("/api/admin/identity-reviews/:reviewId/resolve", async (req, res) => {
    if (!catalogue) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const parsed = ResolveIdentityReviewRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const resolved = await catalogue.resolveIdentityReview(
        req.params.reviewId,
        parsed.data
      );
      res.json(resolved);
    } catch (error) {
      res.status(400).json({
        error: "REVIEW_RESOLUTION_FAILED",
        message: error instanceof Error ? error.message : "Failed to resolve review item",
      });
    }
  });

  app.get("/api/admin/catalogue-stats", async (_req, res) => {
    if (!catalogueSync) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const stats = await catalogueSync.getStats();
    res.json(stats);
  });

  app.post("/api/admin/catalogue-sync", async (req, res) => {
    if (!catalogueSync) {
      res.status(503).json({ error: "CATALOGUE_UNAVAILABLE", message: "Database required." });
      return;
    }
    const parsed = CatalogueSyncRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await catalogueSync.runSync(parsed.data);
      res.json(result);
    } catch (error) {
      res.status(400).json({
        error: "CATALOGUE_SYNC_FAILED",
        message: error instanceof Error ? error.message : "Catalogue sync failed",
      });
    }
  });

  app.post("/api/auctions", async (req, res) => {
    const parsed = CreateAuctionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const snapshot = await manager.createAuctionFromPool(parsed.data);
      const roomChannel = `room:${snapshot.roomCode}`;
      io.to(roomChannel).emit(SOCKET_EVENTS.AUCTION_STATE, {
        snapshot,
        missedEvents: [],
      });
      const details = await manager.getRoomDetails(snapshot.roomCode);
      if (details) {
        io.to(roomChannel).emit(SOCKET_EVENTS.ROOM_STATE, details);
      }
      res.status(201).json(snapshot);
    } catch (error) {
      res.status(400).json({
        error: "AUCTION_CREATION_FAILED",
        message: error instanceof Error ? error.message : "Unable to create auction",
      });
    }
  });

  app.get("/api/auctions/:auctionId/state", async (req, res) => {
    const lastSequence = Number(req.query.lastSequence ?? 0);
    const syncState = await manager.getSyncState(
      req.params.auctionId,
      Number.isFinite(lastSequence) ? lastSequence : 0
    );
    if (!syncState) {
      res.status(404).json({ error: "AUCTION_NOT_FOUND" });
      return;
    }
    res.json(syncState);
  });

  app.get("/api/auctions/:auctionId/results", async (req, res) => {
    const results = await manager.getAuctionResults(req.params.auctionId);
    if (!results) {
      res.status(404).json({ error: "AUCTION_NOT_FOUND" });
      return;
    }
    res.json(results);
  });

  app.post("/api/auctions/:auctionId/results", async (req, res) => {
    const parsed = ScoringWeightsSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_WEIGHTS", details: parsed.error.flatten() });
      return;
    }
    const results = await manager.getAuctionResults(req.params.auctionId, parsed.data);
    if (!results) {
      res.status(404).json({ error: "AUCTION_NOT_FOUND" });
      return;
    }
    res.json(results);
  });

  app.post("/api/auctions/:auctionId/control", async (req, res) => {
    const parsed = HostControlRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await manager.controlAuction(
        req.params.auctionId,
        parsed.data.userId,
        parsed.data.action
      );
      const roomChannel = `room:${result.snapshot.roomCode}`;
      const eventMap: Record<string, string> = {
        LOT_STARTED: SOCKET_EVENTS.LOT_STARTED,
        LOT_SOLD: SOCKET_EVENTS.LOT_SOLD,
        LOT_UNSOLD: SOCKET_EVENTS.LOT_UNSOLD,
        AUCTION_PAUSED: SOCKET_EVENTS.AUCTION_PAUSED,
        AUCTION_RESUMED: SOCKET_EVENTS.AUCTION_RESUMED,
      };
      const socketEvent = eventMap[result.event.eventType] ?? SOCKET_EVENTS.AUCTION_STATE;
      io.to(roomChannel).emit(socketEvent, result);
      if (result.snapshot.status === "COMPLETED") {
        io.to(roomChannel).emit(SOCKET_EVENTS.AUCTION_COMPLETED, result);
      }
      res.json(result);
    } catch (error) {
      res.status(400).json({
        error: "CONTROL_REJECTED",
        message: error instanceof Error ? error.message : "Action rejected",
      });
    }
  });

  io.on("connection", (socket) => {
    socket.on(SOCKET_EVENTS.ROOM_JOIN, async (data: { roomCode?: string; userId?: string }) => {
      if (!data?.roomCode || !data?.userId) return;
      const role = await store.getMemberRole(data.roomCode, data.userId);
      if (!role) return;
      socket.data.userId = data.userId;
      socket.data.roomCode = data.roomCode.toUpperCase();
      await socket.join(`room:${socket.data.roomCode}`);
      const details = await manager.getRoomDetails(socket.data.roomCode);
      if (details) {
        socket.emit(SOCKET_EVENTS.ROOM_STATE, details);
      }
    });

    socket.on(
      SOCKET_EVENTS.AUCTION_SYNC,
      async (data: { auctionId?: string; lastSequence?: number }) => {
        if (!data?.auctionId) return;
        const sync = await manager.getSyncState(data.auctionId, data.lastSequence ?? 0);
        if (sync) {
          socket.emit(SOCKET_EVENTS.AUCTION_STATE, sync);
        }
      }
    );

    socket.on(SOCKET_EVENTS.BID_PLACE, async (rawPayload: unknown) => {
      const userId = socket.data.userId as string | undefined;
      if (!userId) {
        socket.emit(SOCKET_EVENTS.BID_REJECTED, {
          reasonCode: "UNAUTHORIZED_ROLE",
          message: "Join a room before placing bids.",
        });
        return;
      }

      const parsed = PlaceBidPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.BID_REJECTED, {
          reasonCode: "BID_TOO_LOW",
          message: "Invalid bid payload.",
        });
        return;
      }

      const outcome = await manager.placeBid(userId, parsed.data);
      if (!outcome.accepted) {
        socket.emit(SOCKET_EVENTS.BID_REJECTED, {
          reasonCode: outcome.reasonCode,
          message: outcome.message,
        });
        return;
      }

      if (!outcome.duplicate) {
        io.to(`room:${outcome.snapshot.roomCode}`).emit(SOCKET_EVENTS.BID_ACCEPTED, {
          event: outcome.event,
          snapshot: outcome.snapshot,
        });
      }
    });
  });

  return { app, httpServer, io, manager, automatedRunner };
}
