"use client";

import { useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import {
  POOL_PRESET_DEFINITIONS,
  SOCKET_EVENTS,
  type AuctionMode,
  type AuthoritativeAuctionSnapshot,
  type CatalogueFormatCode,
  type CatalogueStatsSummary,
  type IdentityReviewQueueView,
  type PlayerCatalogueItem,
  type PoolPresetCode,
  type PoolPresetDefinition,
  type PoolSelectionStrategy,
  type RoomMemberRole,
} from "@auction-arena/shared";
import { BrandLogo } from "./BrandLogo";
import { LiveAuctionRoom } from "./LiveAuctionRoom";

export interface GuestSession {
  roomId: string;
  roomCode: string;
  roomName: string;
  userId: string;
  displayName: string;
  guestToken: string;
  role: RoomMemberRole;
}

interface RoomDetails {
  roomId: string;
  roomCode: string;
  roomName: string;
  members: Array<{ userId: string; displayName: string; role: RoomMemberRole }>;
  auctions: Array<{
    auctionId: string;
    name: string;
    mode: string;
    status: string;
    formatCode: string;
  }>;
}

interface PoolItem {
  poolId: string;
  name: string;
  formatCode: string;
  selectionMethod: string;
  playerCount: number;
}

interface RoomWorkspaceProps {
  apiUrl: string;
  socketUrl: string;
  session: GuestSession;
  onLeave: () => void;
}

const COUNTRY_FILTER_OPTIONS = [
  { code: "IND", label: "IND" },
  { code: "AUS", label: "AUS" },
  { code: "ENG", label: "ENG" },
  { code: "PAK", label: "PAK" },
  { code: "SA", label: "SA" },
  { code: "NZ", label: "NZ" },
  { code: "WI", label: "WI" },
  { code: "SL", label: "SL" },
  { code: "BAN", label: "BAN" },
  { code: "AFG", label: "AFG" },
] as const;

const ERA_QUICK_PRESETS = [
  { label: "All Eras", start: "", end: "" },
  { label: "2020s", start: "2020", end: "2026" },
  { label: "2010s", start: "2010", end: "2019" },
  { label: "2000s", start: "2000", end: "2009" },
  { label: "Pre-2000", start: "1970", end: "1999" },
] as const;

const AVATAR_COLORS = [
  "bg-[#0F172A] text-white",
  "bg-[#4F75E8] text-white",
  "bg-purple-600 text-white",
  "bg-emerald-600 text-white",
  "bg-amber-500 text-slate-950",
];

export function RoomWorkspace({
  apiUrl,
  socketUrl,
  session,
  onLeave,
}: RoomWorkspaceProps) {
  const [tab, setTab] = useState<
    "lobby" | "configure" | "pools" | "sync" | "reviews"
  >("lobby");
  const [roomDetails, setRoomDetails] = useState<RoomDetails | null>(null);
  const [players, setPlayers] = useState<PlayerCatalogueItem[]>([]);
  const [pools, setPools] = useState<PoolItem[]>([]);
  const [reviews, setReviews] = useState<IdentityReviewQueueView[]>([]);
  const [nlPrompt, setNlPrompt] = useState("");
  const [nlExplanation, setNlExplanation] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "ACTIVE" | "RETIRED">("");
  const [formatFilter, setFormatFilter] = useState<"" | CatalogueFormatCode>("");
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [poolName, setPoolName] = useState("Starter Pool");
  const [poolFormat, setPoolFormat] = useState<CatalogueFormatCode>("T20I");
  const [poolStatusFilter, setPoolStatusFilter] = useState<
    "ALL" | "ACTIVE" | "RETIRED"
  >("ALL");
  const [poolPreset, setPoolPreset] = useState<PoolPresetCode>("BEST_T20I");
  const [selectionStrategy, setSelectionStrategy] =
    useState<PoolSelectionStrategy>("TOP_PERFORMERS");
  const [poolBatters, setPoolBatters] = useState(35);
  const [poolPaceBowlers, setPoolPaceBowlers] = useState(20);
  const [poolSpinBowlers, setPoolSpinBowlers] = useState(15);
  const [poolAllRounders, setPoolAllRounders] = useState(20);
  const [poolWicketkeepers, setPoolWicketkeepers] = useState(10);
  const [targetPoolSize, setTargetPoolSize] = useState(100);
  const [autoFillShortfall, setAutoFillShortfall] = useState(true);
  const [selectedCountryCodes, setSelectedCountryCodes] = useState<string[]>([]);
  const [eraStartYear, setEraStartYear] = useState("");
  const [eraEndYear, setEraEndYear] = useState("");
  const [minMatches, setMinMatches] = useState(0);
  const [minRuns, setMinRuns] = useState(0);
  const [minWickets, setMinWickets] = useState(0);

  const [catalogueStats, setCatalogueStats] =
    useState<CatalogueStatsSummary | null>(null);
  const [syncMaxMatches, setSyncMaxMatches] = useState(25);
  const [syncCricsheet, setSyncCricsheet] = useState(true);
  const [syncWikipedia, setSyncWikipedia] = useState(true);
  const [syncLoading, setSyncLoading] = useState(false);

  const [auctionName, setAuctionName] = useState("Best T20I Players");
  const [auctionFormat, setAuctionFormat] = useState<CatalogueFormatCode>("T20I");
  const [auctionMode, setAuctionMode] = useState<AuctionMode>("HOST_CONTROLLED");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedPoolId, setSelectedPoolId] = useState("");
  const [startingPurse, setStartingPurse] = useState(1000);
  const [minSquad, setMinSquad] = useState(2);
  const [maxSquad, setMaxSquad] = useState(5);
  const [bidIncrement, setBidIncrement] = useState(20);
  const [timerSeconds, setTimerSeconds] = useState(45);
  const [enableBots, setEnableBots] = useState(false);
  const [minBatters, setMinBatters] = useState(1);
  const [minBowlers, setMinBowlers] = useState(1);
  const [minAllRounders, setMinAllRounders] = useState(0);
  const [minKeepers, setMinKeepers] = useState(0);

  const [copiedCode, setCopiedCode] = useState(false);
  const [activeAuctionId, setActiveAuctionId] = useState<string | null>(null);
  const [dismissedAuctionId, setDismissedAuctionId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isHost = session.role === "HOST" || session.role === "CO_HOST";

  const refreshData = useCallback(async () => {
    const [roomRes, poolRes, reviewRes, statsRes] = await Promise.all([
      fetch(`${apiUrl}/api/rooms/${session.roomCode}`),
      fetch(`${apiUrl}/api/pools?ownerUserId=${session.userId}`),
      fetch(`${apiUrl}/api/admin/identity-reviews`),
      fetch(`${apiUrl}/api/admin/catalogue-stats`),
    ]);
    if (roomRes.ok) {
      setRoomDetails(await roomRes.json());
    }
    if (poolRes.ok) {
      const data = (await poolRes.json()) as { pools: PoolItem[] };
      setPools(data.pools);
    }
    if (reviewRes.ok) {
      const reviewData = (await reviewRes.json()) as {
        items: IdentityReviewQueueView[];
      };
      setReviews(reviewData.items);
    }
    if (statsRes.ok) {
      setCatalogueStats((await statsRes.json()) as CatalogueStatsSummary);
    }
  }, [apiUrl, session.roomCode, session.userId]);

  const loadPlayers = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("limit", "300");
    if (searchText.trim()) params.set("query", searchText.trim());
    if (roleFilter) params.set("primaryRole", roleFilter);
    if (statusFilter) params.set("internationalStatus", statusFilter);
    if (formatFilter) params.set("formatCode", formatFilter);
    const res = await fetch(`${apiUrl}/api/players?${params.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as { players: PlayerCatalogueItem[] };
      setPlayers(data.players);
    }
  }, [apiUrl, searchText, roleFilter, statusFilter, formatFilter]);

  useEffect(() => {
    void refreshData();
    void loadPlayers();
  }, [refreshData, loadPlayers]);

  useEffect(() => {
    if (activeAuctionId) return;

    const applyRoomUpdate = (details: RoomDetails) => {
      setRoomDetails(details);
      const latest = details.auctions?.[0];
      if (
        latest &&
        latest.status !== "COMPLETED" &&
        latest.auctionId !== dismissedAuctionId
      ) {
        setActiveAuctionId(latest.auctionId);
      }
    };

    const socket = io(socketUrl, { transports: ["websocket", "polling"] });
    socket.on("connect", () => {
      socket.emit(SOCKET_EVENTS.ROOM_JOIN, {
        roomCode: session.roomCode,
        userId: session.userId,
      });
    });
    socket.on(SOCKET_EVENTS.ROOM_STATE, (details: RoomDetails) => {
      applyRoomUpdate(details);
    });
    const onAuctionBroadcast = (payload: { snapshot?: AuthoritativeAuctionSnapshot }) => {
      const snap = payload?.snapshot;
      if (
        snap &&
        snap.status !== "COMPLETED" &&
        snap.auctionId !== dismissedAuctionId
      ) {
        setActiveAuctionId(snap.auctionId);
      }
    };
    socket.on(SOCKET_EVENTS.AUCTION_STATE, onAuctionBroadcast);
    socket.on(SOCKET_EVENTS.LOT_STARTED, onAuctionBroadcast);

    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${apiUrl}/api/rooms/${session.roomCode}`);
        if (res.ok) {
          applyRoomUpdate((await res.json()) as RoomDetails);
        }
      } catch {
        // Ignore transient poll errors while server restarts
      }
    }, 2500);

    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, [
    apiUrl,
    socketUrl,
    session.roomCode,
    session.userId,
    activeAuctionId,
    dismissedAuctionId,
  ]);

  if (activeAuctionId) {
    return (
      <LiveAuctionRoom
        apiUrl={API_URL_CLEAN(apiUrl)}
        socketUrl={socketUrl}
        auctionId={activeAuctionId}
        roomCode={session.roomCode}
        userId={session.userId}
        userRole={session.role}
        onExit={() => {
          setDismissedAuctionId(activeAuctionId);
          setActiveAuctionId(null);
          void refreshData();
        }}
      />
    );
  }

  function toggleCountryFilter(code: string) {
    setSelectedPoolId("");
    setSelectedCountryCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }

  function applyTargetPoolSize(nextSize: number) {
    const safeSize = Math.max(1, Math.min(500, Math.round(nextSize || 1)));
    const adjustedBatters = safeSize === 1 ? 1 : Math.round(safeSize * 0.35);
    const pace = Math.round(safeSize * 0.2);
    const spin = Math.round(safeSize * 0.15);
    const allRound = Math.round(safeSize * 0.2);
    const keepers = Math.max(
      0,
      safeSize - (adjustedBatters + pace + spin + allRound)
    );
    setSelectedPoolId("");
    setPoolPreset("CUSTOM");
    setTargetPoolSize(safeSize);
    setPoolBatters(adjustedBatters);
    setPoolPaceBowlers(pace);
    setPoolSpinBowlers(spin);
    setPoolAllRounders(allRound);
    setPoolWicketkeepers(keepers);
  }

  function applyPoolPreset(preset: PoolPresetDefinition) {
    setSelectedPoolId("");
    setPoolPreset(preset.code);
    setPoolFormat(preset.formatCode);
    setAuctionFormat(preset.formatCode);
    setPoolStatusFilter(preset.playerStatusFilter);
    setSelectionStrategy(preset.selectionStrategy);
    setPoolBatters(preset.defaultCounts.batters);
    setPoolPaceBowlers(preset.defaultCounts.paceBowlers);
    setPoolSpinBowlers(preset.defaultCounts.spinBowlers);
    setPoolAllRounders(preset.defaultCounts.allRounders);
    setPoolWicketkeepers(preset.defaultCounts.wicketkeepers);
    setTargetPoolSize(
      preset.defaultCounts.batters +
        preset.defaultCounts.paceBowlers +
        preset.defaultCounts.spinBowlers +
        preset.defaultCounts.allRounders +
        preset.defaultCounts.wicketkeepers
    );
    setAuctionName(preset.label);
  }

  async function handleCopyRoomCode() {
    try {
      await navigator.clipboard.writeText(session.roomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  }

  async function handleSaveManualPool() {
    setError(null);
    setMessage(null);
    if (selectedPlayerIds.length === 0) {
      setError("Select at least one player to save a pool.");
      return;
    }
    const res = await fetch(`${apiUrl}/api/pools`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerUserId: session.userId,
        name: poolName,
        formatCode: poolFormat,
        visibility: "SHARED",
        players: selectedPlayerIds.map((playerId) => ({
          playerId,
          basePrice: 50,
        })),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message ?? "Failed to save pool.");
      return;
    }
    setSelectedPoolId(data.poolId);
    setMessage(`Saved pool "${data.name}" (${data.playerCount} players).`);
    await refreshData();
  }

  async function handleGenerateAutoPool(overrideFormat?: CatalogueFormatCode) {
    setError(null);
    setMessage(null);
    const targetFormat = overrideFormat ?? poolFormat;
    const presetMeta = POOL_PRESET_DEFINITIONS.find((p) => p.code === poolPreset);
    const labelPrefix = presetMeta ? presetMeta.label : auctionName || poolName;
    const parsedEraStart = eraStartYear.trim() ? Number(eraStartYear.trim()) : undefined;
    const parsedEraEnd = eraEndYear.trim() ? Number(eraEndYear.trim()) : undefined;
    const res = await fetch(`${apiUrl}/api/pools/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerUserId: session.userId,
        name: `${labelPrefix} (${targetFormat})`,
        formatCode: targetFormat,
        visibility: "SHARED",
        preset: poolPreset,
        selectionStrategy,
        playerStatusFilter: poolStatusFilter,
        countryCodes: selectedCountryCodes.length > 0 ? selectedCountryCodes : undefined,
        minMatches: minMatches > 0 ? minMatches : 0,
        minRuns: minRuns > 0 ? minRuns : 0,
        minWickets: minWickets > 0 ? minWickets : 0,
        eraStartYear:
          parsedEraStart !== undefined && !Number.isNaN(parsedEraStart)
            ? parsedEraStart
            : undefined,
        eraEndYear:
          parsedEraEnd !== undefined && !Number.isNaN(parsedEraEnd)
            ? parsedEraEnd
            : undefined,
        requireFormatStats: presetMeta?.requireFormatStats ?? true,
        targetPoolSize,
        autoFillShortfall,
        paceBowlers: poolPaceBowlers,
        spinBowlers: poolSpinBowlers,
        roleCounts: {
          BATTER: poolBatters,
          BOWLER: poolPaceBowlers + poolSpinBowlers,
          ALL_ROUNDER: poolAllRounders,
          WICKETKEEPER: poolWicketkeepers,
        },
        defaultBasePrice: 50,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message ?? "Auto-generation failed.");
      return null;
    }
    setSelectedPoolId(data.poolId);
    const warnNote =
      Array.isArray(data.warnings) && data.warnings.length > 0
        ? ` Note: ${data.warnings.join(" ")}`
        : "";
    setMessage(
      `Built pool "${data.name}" (${data.players.length} players, strategy: ${selectionStrategy}).${warnNote}`
    );
    await refreshData();
    return data.poolId as string;
  }

  async function handleSyncCatalogue() {
    setError(null);
    setMessage(null);
    setSyncLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/admin/catalogue-sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxMatchesPerFormat: syncMaxMatches,
          includeCricsheet: syncCricsheet,
          includeWikipediaLegends: syncWikipedia,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message ?? "Catalogue sync failed.");
      }
      setCatalogueStats(data.stats);
      setMessage(
        `Catalogue synced: ${data.stats.totalPlayers} total players (${data.stats.activePlayers} active, ${data.stats.retiredLegends} retired legends).`
      );
      await loadPlayers();
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncLoading(false);
    }
  }

  async function handleNlPreview() {
    setError(null);
    setMessage(null);
    if (!nlPrompt.trim()) return;
    const res = await fetch(`${apiUrl}/api/pools/nl-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: nlPrompt, defaultBasePrice: 50 }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message ?? "NL filter translation failed.");
      return;
    }
    setNlExplanation(data.translation.explanation);
    setSelectedPlayerIds(
      (data.players as Array<{ playerId: string }>).map((p) => p.playerId)
    );
    if (data.warnings?.length) {
      setMessage(data.warnings.join(" "));
    } else {
      setMessage(
        `Matched ${data.players.length} verified players from catalogue. Review and click Save Manual Pool.`
      );
    }
  }

  async function handleResolveReview(
    reviewId: string,
    action: "MERGED" | "SPLIT_NEW_PLAYER" | "REJECTED",
    targetPlayerId?: string
  ) {
    setError(null);
    setMessage(null);
    const res = await fetch(
      `${apiUrl}/api/admin/identity-reviews/${reviewId}/resolve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, targetPlayerId }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      setError(data.message ?? "Failed to resolve identity review.");
      return;
    }
    setMessage(`Resolved review item (${data.status}).`);
    await refreshData();
    await loadPlayers();
  }

  async function handleCreateAuction() {
    setError(null);
    setMessage(null);

    let poolToUse = selectedPoolId;
    if (!poolToUse) {
      const builtId = await handleGenerateAutoPool(auctionFormat);
      if (!builtId) return;
      poolToUse = builtId;
    }

    // Fetch live room members right at launch time so recently joined incognito windows are never missed.
    let latestMembers = roomDetails?.members ?? [];
    try {
      const freshRes = await fetch(`${apiUrl}/api/rooms/${session.roomCode}`);
      if (freshRes.ok) {
        const freshDetails = (await freshRes.json()) as RoomDetails;
        setRoomDetails(freshDetails);
        latestMembers = freshDetails.members;
      }
    } catch {
      // Server createAuctionFromPool also attaches any missing non-spectator room members.
    }

    const humanMembers = latestMembers.filter((m) => m.role !== "SPECTATOR");
    const teams = humanMembers.map((m) => ({
      name: `${m.displayName} XI`,
      ownerUserId: m.userId,
      isBot: false,
    }));

    if (enableBots || teams.length < 2) {
      teams.push({
        name: "Arena Bot XI",
        ownerUserId: session.userId,
        isBot: true,
      });
      if (teams.length < 2) {
        teams.push({
          name: "Challenger Bot XI",
          ownerUserId: session.userId,
          isBot: true,
        });
      }
    }

    const res = await fetch(`${apiUrl}/api/auctions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode: session.roomCode,
        hostUserId: session.userId,
        name: auctionName,
        formatCode: auctionFormat,
        mode: auctionMode,
        poolId: poolToUse,
        rules: {
          startingPurse,
          minSquadSize: minSquad,
          maxSquadSize: maxSquad,
          roleQuotas: {
            BATTER: { min: minBatters, max: maxSquad },
            BOWLER: { min: minBowlers, max: maxSquad },
            ALL_ROUNDER: { min: minAllRounders, max: maxSquad },
            WICKETKEEPER: { min: minKeepers, max: maxSquad },
          },
          defaultBasePrice: 50,
          bidIncrementRules: { type: "FIXED", amount: bidIncrement },
          minReservePerEmptySlot: 50,
          timerSeconds,
          antiSnipeExtendSeconds: 10,
          antiSnipeWindowSeconds: 10,
          allowSpectators: true,
          preventInvalidRoleBids: true,
          enableBotBidders: enableBots,
        },
        teams: teams.map((t) =>
          t.isBot ? { name: t.name, isBot: true, maxValuationMultiplier: 2.5 } : t
        ),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message ?? "Unable to lock pool and create auction.");
      return;
    }
    setDismissedAuctionId(null);
    setActiveAuctionId(data.auctionId);
  }

  const latestAuction = roomDetails?.auctions?.[0] ?? null;
  const activePresetMeta =
    POOL_PRESET_DEFINITIONS.find((p) => p.code === poolPreset) ??
    POOL_PRESET_DEFINITIONS[0];

  return (
    <div className="min-h-screen bg-[#F4F6FB] text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col md:flex-row">
        {/* Midnight Navy Sidebar */}
        <aside className="no-print flex w-full flex-col justify-between bg-[#0F172A] p-5 text-slate-200 md:w-64 md:shrink-0">
          <div>
            <div className="px-2 py-2">
              <BrandLogo variant="dark" />
            </div>

            <nav className="mt-6 flex gap-2 overflow-x-auto md:flex-col md:gap-1.5">
              {(
                [
                  ["lobby", "Room Lobby"],
                  ["configure", "Configure Game"],
                  ["pools", "Customise Pool"],
                  ["sync", "Data & Sync"],
                  ["reviews", `Identity Review (${reviews.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`whitespace-nowrap rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition ${
                    tab === key
                      ? "bg-[#F5E9D3] text-[#0F172A] shadow-sm"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>

          <div className="mt-6 flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 p-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#4F75E8] text-xs font-bold text-white">
                {session.displayName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  {session.displayName}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {session.role}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLeave}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/10"
            >
              Exit
            </button>
          </div>
        </aside>

        {/* Main Light Editorial Workspace */}
        <main className="flex-1 p-4 sm:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onLeave}
                className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
              >
                ← Back
              </button>
              <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
                Room: <span className="font-mono">{session.roomCode}</span>
                <span className="ml-2 text-sm font-normal text-slate-500">
                  ({session.roomName})
                </span>
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 shadow-sm">
                Code: <strong className="font-mono text-slate-900">{session.roomCode}</strong>
              </span>
              <button
                type="button"
                onClick={() => void handleCopyRoomCode()}
                className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
              >
                {copiedCode ? "Copied!" : "Share"}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            >
              {error}
            </div>
          )}
          {message && (
            <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {message}
            </div>
          )}

          {/* TAB 1: ROOM LOBBY (Matches Middle-Left Mockup) */}
          {tab === "lobby" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Dark Trophy Banner */}
                <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#314B86] p-7 text-white shadow-lg lg:col-span-2">
                  <div className="flex flex-wrap items-center gap-6">
                    <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-white/10 text-4xl shadow-inner">
                      🏆
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold">Ready for Auction?</h2>
                      <p className="mt-1 text-sm text-slate-300">
                        Invite your friends using room code{" "}
                        <span className="font-mono font-semibold text-amber-300">
                          {session.roomCode}
                        </span>{" "}
                        and start bidding.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-3">
                        {latestAuction ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDismissedAuctionId(null);
                              setActiveAuctionId(latestAuction.auctionId);
                            }}
                            className="rounded-full bg-[#F5E9D3] px-5 py-2.5 text-xs font-bold text-[#0F172A] shadow transition hover:bg-[#efe0c4]"
                          >
                            {latestAuction.status === "COMPLETED"
                              ? "View Auction Results →"
                              : "Enter Live Auction →"}
                          </button>
                        ) : null}
                        {isHost && (
                          <button
                            type="button"
                            onClick={() => setTab("configure")}
                            className="rounded-full border border-white/25 bg-white/10 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
                          >
                            {latestAuction ? "Create New Auction →" : "Configure & Start Auction →"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Stats Cards */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-medium text-slate-500">Participants</div>
                    <div className="mt-1 text-2xl font-bold text-slate-900">
                      {roomDetails?.members.length ?? 1}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="text-xs font-medium text-slate-500">Mode</div>
                    <div className="mt-1 text-base font-bold text-slate-900">
                      {auctionMode === "HOST_CONTROLLED" ? "Host-Controlled" : "Automated"}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Connected Players */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">Connected Players</h3>
                    <button
                      type="button"
                      onClick={() => void refreshData()}
                      className="text-xs font-semibold text-[#4F75E8] hover:underline"
                    >
                      Refresh
                    </button>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-5">
                    {(roomDetails?.members ?? []).map((m, idx) => (
                      <div key={m.userId} className="flex flex-col items-center text-center">
                        <div
                          className={`flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold shadow-sm ${
                            AVATAR_COLORS[idx % AVATAR_COLORS.length]
                          }`}
                        >
                          {m.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="mt-1.5 text-xs font-semibold text-slate-900">
                          {m.displayName}
                        </div>
                        <div className="text-[10px] text-slate-500">({m.role})</div>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handleCopyRoomCode()}
                      className="flex flex-col items-center text-center"
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-slate-300 text-lg text-slate-400 hover:border-[#4F75E8] hover:text-[#4F75E8]">
                        +
                      </div>
                      <span className="mt-1.5 text-xs font-medium text-slate-500">
                        Invite More
                      </span>
                    </button>
                  </div>
                </div>

                {/* Share Room Code Card */}
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
                  <div className="text-xs font-semibold text-slate-500">Share Room Code</div>
                  <div className="my-3 font-mono text-3xl font-extrabold tracking-widest text-slate-900">
                    {session.roomCode}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyRoomCode()}
                    className="mx-auto rounded-full border border-slate-200 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedCode ? "Copied!" : "Copy Code"}
                  </button>
                </div>
              </div>

              {/* Room Auctions List */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-bold text-slate-900">Room Auctions</h3>
                {(roomDetails?.auctions ?? []).length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    No auctions created yet. Use &ldquo;Configure Game&rdquo; to select a pool
                    preset and launch.
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {roomDetails?.auctions.map((a) => (
                      <div
                        key={a.auctionId}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                      >
                        <div>
                          <div className="text-sm font-bold text-slate-900">{a.name}</div>
                          <div className="text-xs text-slate-500">
                            {a.formatCode} • {a.mode} • {a.status}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveAuctionId(a.auctionId)}
                          className="rounded-full bg-[#0F172A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          {a.status === "COMPLETED" ? "Results" : "Enter"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: CONFIGURE GAME (Matches Top-Right Mockup + Presets & Pace/Spin Counts) */}
          {tab === "configure" && (
            <div className="space-y-6">
              {!isHost ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
                  Only the room host can configure and launch an auction.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  {/* Left: Basic Settings & Advanced Options */}
                  <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
                    <h2 className="text-lg font-bold text-slate-900">Basic Settings</h2>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600">
                        Auction Name
                      </label>
                      <input
                        value={auctionName}
                        onChange={(e) => setAuctionName(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-[#4F75E8] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600">
                        Starting Purse
                      </label>
                      <input
                        type="number"
                        value={startingPurse}
                        onChange={(e) => setStartingPurse(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-[#4F75E8] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600">
                        Auction Mode
                      </label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
                        <button
                          type="button"
                          onClick={() => setAuctionMode("HOST_CONTROLLED")}
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            auctionMode === "HOST_CONTROLLED"
                              ? "bg-[#0F172A] text-white shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Host-Controlled
                        </button>
                        <button
                          type="button"
                          onClick={() => setAuctionMode("AUTOMATED")}
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            auctionMode === "AUTOMATED"
                              ? "bg-[#0F172A] text-white shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Automated
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600">
                        Format &amp; Player Era
                      </label>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        <select
                          value={auctionFormat}
                          onChange={(e) => {
                            const nextFmt = e.target.value as CatalogueFormatCode;
                            setSelectedPoolId("");
                            setAuctionFormat(nextFmt);
                            setPoolFormat(nextFmt);
                          }}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-900"
                        >
                          <option value="TEST">TEST (International)</option>
                          <option value="ODI">ODI (International)</option>
                          <option value="T20I">T20I (International)</option>
                          <option value="FRANCHISE_T20">FRANCHISE T20 (IPL)</option>
                        </select>
                        <select
                          value={poolStatusFilter}
                          onChange={(e) => {
                            setSelectedPoolId("");
                            setPoolStatusFilter(
                              e.target.value as "ALL" | "ACTIVE" | "RETIRED"
                            );
                          }}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-900"
                        >
                          <option value="ALL">Active + Legends</option>
                          <option value="ACTIVE">Active Players Only</option>
                          <option value="RETIRED">Retired Legends Only</option>
                        </select>
                      </div>
                    </div>

                    {/* Collapsible Advanced Options */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70">
                      <button
                        type="button"
                        onClick={() => setShowAdvanced((v) => !v)}
                        className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-slate-800"
                      >
                        <span>Advanced Options (Squad Quotas, Increments, Timer &amp; Bots)</span>
                        <span>{showAdvanced ? "▲" : "▼"}</span>
                      </button>
                      {showAdvanced && (
                        <div className="grid grid-cols-2 gap-3 border-t border-slate-200 p-4 sm:grid-cols-3">
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Bid Increment
                            </label>
                            <input
                              type="number"
                              value={bidIncrement}
                              onChange={(e) => setBidIncrement(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Min Squad
                            </label>
                            <input
                              type="number"
                              value={minSquad}
                              onChange={(e) => setMinSquad(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Max Squad
                            </label>
                            <input
                              type="number"
                              value={maxSquad}
                              onChange={(e) => setMaxSquad(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Timer (s)
                            </label>
                            <input
                              type="number"
                              value={timerSeconds}
                              onChange={(e) => setTimerSeconds(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Min Batters
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={minBatters}
                              onChange={(e) => setMinBatters(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Min Bowlers
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={minBowlers}
                              onChange={(e) => setMinBowlers(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Min All-rounders
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={minAllRounders}
                              onChange={(e) => setMinAllRounders(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500">
                              Min Keepers
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={minKeepers}
                              onChange={(e) => setMinKeepers(Number(e.target.value))}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <label className="col-span-2 flex items-center gap-2 pt-1 text-xs text-slate-700 sm:col-span-3">
                            <input
                              type="checkbox"
                              checked={enableBots}
                              onChange={(e) => setEnableBots(e.target.checked)}
                            />
                            Enable simulated AI Bot Team (used in Automated mode)
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Select Pool Preset + Pace/Spin/Role Counts */}
                  <div className="flex flex-col justify-between space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-6">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-slate-900">
                          Select Pool Preset
                        </h2>
                        <span className="rounded-md bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          Recommended
                        </span>
                      </div>

                      {/* Featured Preset Stadium Banner */}
                      <div className="rounded-2xl bg-gradient-to-r from-[#0F172A] to-[#27407A] p-4 text-white">
                        <div className="text-xs uppercase tracking-wider text-amber-300">
                          {activePresetMeta.formatCode} •{" "}
                          {selectionStrategy === "TOP_PERFORMERS"
                            ? "Top Ranked"
                            : "Balanced Random"}
                        </div>
                        <div className="mt-1 text-base font-bold">
                          {poolPreset === "CUSTOM"
                            ? "Custom Pool Configuration"
                            : activePresetMeta.label}
                        </div>
                        <p className="mt-1 text-xs text-slate-300">
                          {activePresetMeta.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {POOL_PRESET_DEFINITIONS.map((preset) => (
                          <button
                            key={preset.code}
                            type="button"
                            onClick={() => applyPoolPreset(preset)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              poolPreset === preset.code
                                ? "border-[#0F172A] bg-[#0F172A] text-white"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      {/* Selection Strategy Toggle */}
                      <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Selection Mode
                        </label>
                        <div className="mt-1 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPoolId("");
                              setSelectionStrategy("BALANCED_RANDOM");
                            }}
                            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                              selectionStrategy === "BALANCED_RANDOM"
                                ? "bg-[#0F172A] text-white shadow-sm"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Random (Matching Criteria)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPoolId("");
                              setSelectionStrategy("TOP_PERFORMERS");
                            }}
                            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                              selectionStrategy === "TOP_PERFORMERS"
                                ? "bg-[#0F172A] text-white shadow-sm"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Best / Top Ranked
                          </button>
                        </div>
                      </div>

                      {/* Criteria Filters: Countries, Era & Min Stats */}
                      <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-600">
                              Countries Filter
                            </span>
                            {selectedCountryCodes.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPoolId("");
                                  setSelectedCountryCodes([]);
                                }}
                                className="text-[11px] font-semibold text-[#4F75E8] hover:underline"
                              >
                                Clear ({selectedCountryCodes.length})
                              </button>
                            )}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPoolId("");
                                setSelectedCountryCodes([]);
                              }}
                              className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                                selectedCountryCodes.length === 0
                                  ? "border-[#4F75E8] bg-[#4F75E8] text-white"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              All
                            </button>
                            {COUNTRY_FILTER_OPTIONS.map((c) => {
                              const active = selectedCountryCodes.includes(c.code);
                              return (
                                <button
                                  key={c.code}
                                  type="button"
                                  onClick={() => toggleCountryFilter(c.code)}
                                  className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                                    active
                                      ? "border-[#0F172A] bg-[#0F172A] text-white"
                                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                  }`}
                                >
                                  {c.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <span className="block text-[11px] font-semibold text-slate-600">
                              Era / Career Years
                            </span>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {ERA_QUICK_PRESETS.map((era) => {
                                const isCurrent =
                                  eraStartYear === era.start && eraEndYear === era.end;
                                return (
                                  <button
                                    key={era.label}
                                    type="button"
                                    onClick={() => {
                                      setSelectedPoolId("");
                                      setEraStartYear(era.start);
                                      setEraEndYear(era.end);
                                    }}
                                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                      isCurrent
                                        ? "border-[#0F172A] bg-[#0F172A] text-white"
                                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                    }`}
                                  >
                                    {era.label}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                              <input
                                type="number"
                                min={1877}
                                max={2100}
                                placeholder="From yr"
                                value={eraStartYear}
                                onChange={(e) => {
                                  setSelectedPoolId("");
                                  setEraStartYear(e.target.value);
                                }}
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                              />
                              <input
                                type="number"
                                min={1877}
                                max={2100}
                                placeholder="To yr"
                                value={eraEndYear}
                                onChange={(e) => {
                                  setSelectedPoolId("");
                                  setEraEndYear(e.target.value);
                                }}
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                              />
                            </div>
                          </div>

                          <div>
                            <span className="block text-[11px] font-semibold text-slate-600">
                              Minimum Career Stats
                            </span>
                            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                              <div>
                                <label className="block text-[10px] text-slate-500">
                                  Matches
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={minMatches}
                                  onChange={(e) => {
                                    setSelectedPoolId("");
                                    setMinMatches(Number(e.target.value));
                                  }}
                                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500">
                                  Runs
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={minRuns}
                                  onChange={(e) => {
                                    setSelectedPoolId("");
                                    setMinRuns(Number(e.target.value));
                                  }}
                                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-slate-500">
                                  Wickets
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={minWickets}
                                  onChange={(e) => {
                                    setSelectedPoolId("");
                                    setMinWickets(Number(e.target.value));
                                  }}
                                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                            </div>
                            <p className="mt-1 text-[10px] text-slate-500">
                              Keep Runs/Wickets at 0 when mixing specialist batters &amp; bowlers.
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Total Pool Size & Role / Pace / Spin Composition */}
                      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-semibold text-slate-700">
                              Pool Size &amp; Role Split
                            </span>
                            <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              Target: {Math.max(targetPoolSize, poolBatters + poolPaceBowlers + poolSpinBowlers + poolAllRounders + poolWicketkeepers)} players
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {[15, 25, 50, 100, 150].map((size) => (
                              <button
                                key={size}
                                type="button"
                                onClick={() => applyTargetPoolSize(size)}
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                                  targetPoolSize === size
                                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {size}
                              </button>
                            ))}
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={targetPoolSize}
                              onChange={(e) => {
                                setSelectedPoolId("");
                                setPoolPreset("CUSTOM");
                                setTargetPoolSize(Number(e.target.value));
                              }}
                              title="Custom Target Pool Size (1-500)"
                              className="ml-1 w-16 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500">
                              Batters
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={poolBatters}
                              onChange={(e) => {
                                setSelectedPoolId("");
                                setPoolPreset("CUSTOM");
                                setPoolBatters(Number(e.target.value));
                              }}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500">
                              Pace
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={poolPaceBowlers}
                              onChange={(e) => {
                                setSelectedPoolId("");
                                setPoolPreset("CUSTOM");
                                setPoolPaceBowlers(Number(e.target.value));
                              }}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500">
                              Spin
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={poolSpinBowlers}
                              onChange={(e) => {
                                setSelectedPoolId("");
                                setPoolPreset("CUSTOM");
                                setPoolSpinBowlers(Number(e.target.value));
                              }}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500">
                              All-Round
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={poolAllRounders}
                              onChange={(e) => {
                                setSelectedPoolId("");
                                setPoolPreset("CUSTOM");
                                setPoolAllRounders(Number(e.target.value));
                              }}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500">
                              Keepers
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={poolWicketkeepers}
                              onChange={(e) => {
                                setSelectedPoolId("");
                                setPoolPreset("CUSTOM");
                                setPoolWicketkeepers(Number(e.target.value));
                              }}
                              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                            />
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={autoFillShortfall}
                            onChange={(e) => {
                              setSelectedPoolId("");
                              setAutoFillShortfall(e.target.checked);
                            }}
                          />
                          Auto-fill up to target pool size from other eligible roles if a specific role has fewer players under narrow filters
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={selectedPoolId}
                          onChange={(e) => setSelectedPoolId(e.target.value)}
                          className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900"
                        >
                          <option value="">Auto-build pool on launch...</option>
                          {pools.map((p) => (
                            <option key={p.poolId} value={p.poolId}>
                              {p.name} ({p.playerCount} players)
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleGenerateAutoPool(auctionFormat)}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Build Pool Now
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab("pools")}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Customise Pool →
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCreateAuction()}
                      className="w-full rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-bold text-white shadow transition hover:bg-slate-800"
                    >
                      Lock Pool &amp; Launch Auction →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CUSTOMISE POOL */}
          {tab === "pools" && (
            <div className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-[#4F75E8]">
                  AI-Assisted Filter Preview (Verified DB Only)
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    value={nlPrompt}
                    onChange={(e) => setNlPrompt(e.target.value)}
                    placeholder='e.g. "T20I pool with 2 batters, 2 bowlers, and 1 wicketkeeper from India and Australia"'
                    className="min-w-[240px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void handleNlPreview()}
                    className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Translate &amp; Preview
                  </button>
                </div>
                {nlExplanation && (
                  <p className="mt-2 text-xs text-slate-600">{nlExplanation}</p>
                )}
              </div>

              <div className="flex flex-wrap gap-3">
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search player name or alias..."
                  className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900"
                />
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900"
                >
                  <option value="">All Roles</option>
                  <option value="BATTER">Batter</option>
                  <option value="BOWLER">Bowler</option>
                  <option value="ALL_ROUNDER">All-rounder</option>
                  <option value="WICKETKEEPER">Wicketkeeper</option>
                </select>
                <select
                  value={formatFilter}
                  onChange={(e) =>
                    setFormatFilter(e.target.value as "" | CatalogueFormatCode)
                  }
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900"
                >
                  <option value="">All Formats</option>
                  <option value="TEST">TEST</option>
                  <option value="ODI">ODI</option>
                  <option value="T20I">T20I</option>
                  <option value="FRANCHISE_T20">FRANCHISE T20</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as "" | "ACTIVE" | "RETIRED")
                  }
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900"
                >
                  <option value="">Active &amp; Legends</option>
                  <option value="ACTIVE">Active Players Only</option>
                  <option value="RETIRED">Retired Legends Only</option>
                </select>
                <button
                  type="button"
                  onClick={() => void loadPlayers()}
                  className="rounded-xl bg-[#4F75E8] px-4 py-2 text-xs font-semibold text-white"
                >
                  Filter
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                <span className="font-semibold text-slate-700">
                  Showing {players.length} matching players • Selected:{" "}
                  <span className="text-[#4F75E8]">{selectedPlayerIds.length}</span>
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...players].sort(() => Math.random() - 0.5);
                      setSelectedPlayerIds(
                        shuffled.slice(0, 100).map((p) => p.playerId)
                      );
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    Pick 100 Random
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPlayerIds(players.map((p) => p.playerId))
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    Select All Shown
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPlayerIds([])}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-slate-500 hover:bg-slate-100"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {players.map((player) => {
                  const checked = selectedPlayerIds.includes(player.playerId);
                  return (
                    <label
                      key={player.playerId}
                      className={`flex cursor-pointer items-start justify-between rounded-2xl border p-3.5 text-xs transition ${
                        checked
                          ? "border-[#4F75E8] bg-[#4F75E8]/5"
                          : "border-slate-200 bg-slate-50/70 hover:bg-slate-50"
                      }`}
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          {player.canonicalName} ({player.countryCode ?? "INTL"})
                        </div>
                        <div className="mt-0.5 font-medium text-[#4F75E8]">
                          {player.primaryRole}
                          {player.bowlingStyle ? ` • ${player.bowlingStyle}` : ""}
                        </div>
                        <div className="mt-1 text-slate-500">
                          {player.stats.length > 0
                            ? player.stats
                                .map(
                                  (s) =>
                                    `${s.formatCode}: ${s.runs}r / ${s.wickets}w (${s.careerTotalCompleteness})`
                                )
                                .join(" • ")
                            : "No imported stats yet"}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedPlayerIds((prev) =>
                            e.target.checked
                              ? [...prev, player.playerId]
                              : prev.filter((id) => id !== player.playerId)
                          );
                        }}
                      />
                    </label>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Pool Name
                  </label>
                  <input
                    value={poolName}
                    onChange={(e) => setPoolName(e.target.value)}
                    className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500">Format</label>
                  <select
                    value={poolFormat}
                    onChange={(e) =>
                      setPoolFormat(e.target.value as CatalogueFormatCode)
                    }
                    className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="TEST">TEST</option>
                    <option value="ODI">ODI</option>
                    <option value="T20I">T20I</option>
                    <option value="FRANCHISE_T20">FRANCHISE T20</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveManualPool()}
                  className="rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white"
                >
                  Save Manual Pool ({selectedPlayerIds.length})
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: DATA SOURCES & SYNC */}
          {tab === "sync" && (
            <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">
                Player Catalogue Sources &amp; Live Sync
              </h2>
              <p className="text-xs text-slate-600">
                {catalogueStats
                  ? `${catalogueStats.totalPlayers} canonical players (${catalogueStats.activePlayers} active, ${catalogueStats.retiredLegends} retired legends) • TEST: ${catalogueStats.byFormat.TEST ?? 0} • ODI: ${catalogueStats.byFormat.ODI ?? 0} • T20I: ${catalogueStats.byFormat.T20I ?? 0} • IPL: ${catalogueStats.byFormat.FRANCHISE_T20 ?? 0}`
                  : "Loading catalogue statistics..."}
              </p>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={syncCricsheet}
                    onChange={(e) => setSyncCricsheet(e.target.checked)}
                  />
                  Cricsheet (ODC-BY 1.0)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={syncWikipedia}
                    onChange={(e) => setSyncWikipedia(e.target.checked)}
                  />
                  Wikipedia Legends (CC BY-SA 4.0)
                </label>
                <select
                  value={syncMaxMatches}
                  onChange={(e) => setSyncMaxMatches(Number(e.target.value))}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <option value={15}>15 matches / format</option>
                  <option value={25}>25 matches / format</option>
                  <option value={50}>50 matches / format</option>
                  <option value={100}>100 matches / format</option>
                </select>
                <button
                  type="button"
                  disabled={syncLoading}
                  onClick={() => void handleSyncCatalogue()}
                  className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {syncLoading ? "Syncing..." : "Sync More Players"}
                </button>
              </div>
            </div>
          )}

          {/* TAB 5: IDENTITY REVIEW QUEUE */}
          {tab === "reviews" && (
            <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">
                Ambiguous / Unresolved Identity Queue
              </h2>
              <p className="text-xs text-slate-500">
                Unresolved or ambiguous player names are queued here instead of silently
                merging identities.
              </p>
              {reviews.length === 0 ? (
                <p className="text-sm font-medium text-emerald-700">
                  No pending identity reviews.
                </p>
              ) : (
                <div className="space-y-3">
                  {reviews.map((item) => (
                    <div
                      key={item.reviewId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{item.rawName}</div>
                        <div className="text-slate-500">
                          Source: {item.sourceName} • Record: {item.externalRecordId}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleResolveReview(item.reviewId, "SPLIT_NEW_PLAYER")
                          }
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                        >
                          Create New Player
                        </button>
                        {item.candidates[0] && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleResolveReview(
                                item.reviewId,
                                "MERGED",
                                item.candidates[0].playerId
                              )
                            }
                            className="rounded-lg border border-[#4F75E8] px-3 py-1.5 font-semibold text-[#4F75E8]"
                          >
                            Merge into {item.candidates[0].canonicalName}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleResolveReview(item.reviewId, "REJECTED")
                          }
                          className="rounded-lg border border-rose-300 px-3 py-1.5 font-semibold text-rose-600"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function API_URL_CLEAN(url: string): string {
  return url.replace(/\/+$/, "");
}
