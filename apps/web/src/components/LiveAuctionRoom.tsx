"use client";

import { useEffect, useMemo, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  SOCKET_EVENTS,
  type AuthoritativeAuctionSnapshot,
  type HostControlAction,
  type RoomMemberRole,
} from "@auction-arena/shared";
import { AuctionResultsView } from "./AuctionResultsView";

interface LiveAuctionRoomProps {
  apiUrl: string;
  socketUrl: string;
  auctionId: string;
  roomCode: string;
  userId: string;
  userRole: RoomMemberRole;
  onExit: () => void;
}

interface BidHistoryEntry {
  sequenceNumber: number;
  amount: number;
  teamId: string;
  teamName: string;
}

const FORMAT_BADGES = [
  { code: "TEST", label: "Test" },
  { code: "ODI", label: "ODI" },
  { code: "T20I", label: "T20I" },
  { code: "FRANCHISE_T20", label: "Franchise" },
] as const;

function formatClock(
  lotEndsAtUtc: string | null,
  clockOffsetMs: number,
  nowMs: number
): string {
  if (!lotEndsAtUtc) return "00:00";
  const serverNow = nowMs + clockOffsetMs;
  const totalSec = Math.max(0, Math.ceil((Date.parse(lotEndsAtUtc) - serverNow) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${mins}:${secs}`;
  }
  return `${mins}:${secs}`;
}

export function LiveAuctionRoom({
  apiUrl,
  socketUrl,
  auctionId,
  roomCode,
  userId,
  userRole,
  onExit,
}: LiveAuctionRoomProps) {
  const [snapshot, setSnapshot] = useState<AuthoritativeAuctionSnapshot | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [statusError, setStatusError] = useState<string | null>(null);
  const [bidHistory, setBidHistory] = useState<BidHistoryEntry[]>([]);
  const [customBidInput, setCustomBidInput] = useState<string>("");
  const [socketRef, setSocketRef] = useState<Socket | null>(null);

  const isHost = userRole === "HOST" || userRole === "CO_HOST";

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(interval);
  }, []);

  const incrementStep = useMemo(() => {
    if (!snapshot?.currentLot) return 10;
    const current = snapshot.currentLot.currentHighestBid ?? snapshot.currentLot.basePrice;
    const sched = snapshot.rules.bidIncrementRules;
    if (sched.type === "FIXED") return sched.amount;
    const tier =
      sched.tiers.find((t) => t.upTo === null || current < t.upTo) ??
      sched.tiers[sched.tiers.length - 1];
    return tier.increment;
  }, [snapshot]);

  const nextRequiredBid = useMemo(() => {
    if (!snapshot?.currentLot) return 0;
    const lot = snapshot.currentLot;
    if (lot.currentHighestBid === null) return lot.basePrice;
    return lot.currentHighestBid + incrementStep;
  }, [snapshot, incrementStep]);

  useEffect(() => {
    if (nextRequiredBid > 0) {
      setCustomBidInput(String(nextRequiredBid));
    }
  }, [nextRequiredBid, snapshot?.currentLot?.auctionPlayerId]);

  useEffect(() => {
    let active = true;

    const hydrateFromSync = (
      next: AuthoritativeAuctionSnapshot,
      events?: Array<{
        sequenceNumber: number;
        eventType: string;
        payload: Record<string, unknown>;
      }>
    ) => {
      if (!active) return;
      setSnapshot(next);
      setClockOffsetMs(Date.parse(next.serverTimeUtc) - Date.now());
      setStatusError(null);
      if (events && next.currentLot) {
        const lotId = next.currentLot.auctionPlayerId;
        const matchingBids = events
          .filter(
            (ev) =>
              ev.eventType === "BID_ACCEPTED" && ev.payload.auctionPlayerId === lotId
          )
          .map((ev) => {
            const tid = String(ev.payload.teamId ?? "");
            return {
              sequenceNumber: ev.sequenceNumber,
              amount: Number(ev.payload.amount ?? 0),
              teamId: tid,
              teamName:
                next.teams.find((t) => t.teamId === tid)?.name ?? "Team",
            };
          })
          .reverse();
        setBidHistory(matchingBids.slice(0, 8));
      }
    };

    async function fetchInitial() {
      const res = await fetch(`${apiUrl}/api/auctions/${auctionId}/state?lastSequence=0`);
      if (res.ok && active) {
        const data = (await res.json()) as {
          snapshot: AuthoritativeAuctionSnapshot;
          missedEvents?: Array<{
            sequenceNumber: number;
            eventType: string;
            payload: Record<string, unknown>;
          }>;
        };
        hydrateFromSync(data.snapshot, data.missedEvents);
      }
    }
    void fetchInitial();

    const socket = io(socketUrl, { transports: ["websocket", "polling"] });
    setSocketRef(socket);

    socket.on("connect", () => {
      socket.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, userId });
      socket.emit(SOCKET_EVENTS.AUCTION_SYNC, { auctionId, lastSequence: 0 });
    });

    socket.on(
      SOCKET_EVENTS.AUCTION_STATE,
      (payload: {
        snapshot: AuthoritativeAuctionSnapshot;
        missedEvents?: Array<{
          sequenceNumber: number;
          eventType: string;
          payload: Record<string, unknown>;
        }>;
      }) => {
        hydrateFromSync(payload.snapshot, payload.missedEvents);
      }
    );

    socket.on(
      SOCKET_EVENTS.BID_ACCEPTED,
      (payload: {
        snapshot: AuthoritativeAuctionSnapshot;
        event: {
          sequenceNumber: number;
          payload: { amount?: number; teamId?: string; auctionPlayerId?: string };
        };
      }) => {
        if (!active) return;
        setSnapshot(payload.snapshot);
        setClockOffsetMs(Date.parse(payload.snapshot.serverTimeUtc) - Date.now());
        setStatusError(null);
        const tid = String(payload.event.payload.teamId ?? "");
        const teamName =
          payload.snapshot.teams.find((t) => t.teamId === tid)?.name ?? "Team";
        setBidHistory((prev) =>
          [
            {
              sequenceNumber: payload.event.sequenceNumber,
              amount: Number(payload.event.payload.amount ?? 0),
              teamId: tid,
              teamName,
            },
            ...prev,
          ].slice(0, 8)
        );
      }
    );

    socket.on(
      SOCKET_EVENTS.BID_REJECTED,
      (payload: { reasonCode: string; message: string }) => {
        if (active) setStatusError(`${payload.reasonCode}: ${payload.message}`);
      }
    );

    for (const evName of [
      SOCKET_EVENTS.LOT_STARTED,
      SOCKET_EVENTS.LOT_SOLD,
      SOCKET_EVENTS.LOT_UNSOLD,
      SOCKET_EVENTS.AUCTION_PAUSED,
      SOCKET_EVENTS.AUCTION_RESUMED,
      SOCKET_EVENTS.AUCTION_COMPLETED,
    ]) {
      socket.on(evName, (payload: { snapshot: AuthoritativeAuctionSnapshot }) => {
        if (!active) return;
        setSnapshot(payload.snapshot);
        setClockOffsetMs(Date.parse(payload.snapshot.serverTimeUtc) - Date.now());
        if (
          evName === SOCKET_EVENTS.LOT_STARTED ||
          evName === SOCKET_EVENTS.LOT_SOLD ||
          evName === SOCKET_EVENTS.LOT_UNSOLD
        ) {
          setBidHistory([]);
        }
      });
    }

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [apiUrl, socketUrl, auctionId, roomCode, userId]);

  const myTeam = useMemo(
    () => snapshot?.teams.find((t) => t.ownerUserId === userId) ?? null,
    [snapshot, userId]
  );

  async function sendHostControl(action: HostControlAction) {
    setStatusError(null);
    const res = await fetch(`${apiUrl}/api/auctions/${auctionId}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, action }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusError(data.message ?? "Host action failed.");
      return;
    }
    if (data.snapshot) {
      setSnapshot(data.snapshot);
      setClockOffsetMs(Date.parse(data.snapshot.serverTimeUtc) - Date.now());
      if (
        action === "START" ||
        action === "SETTLE_LOT" ||
        action === "MARK_UNSOLD" ||
        action === "SKIP_LOT"
      ) {
        setBidHistory([]);
      }
    }
  }

  function submitBid(amount: number) {
    if (!socketRef || !snapshot?.currentLot || !myTeam) return;
    if (!Number.isInteger(amount) || amount < nextRequiredBid) {
      setStatusError(
        `Bid must be a whole number >= minimum required bid (${nextRequiredBid}).`
      );
      return;
    }
    setStatusError(null);
    socketRef.emit(SOCKET_EVENTS.BID_PLACE, {
      auctionId,
      auctionPlayerId: snapshot.currentLot.auctionPlayerId,
      teamId: myTeam.teamId,
      amount,
      clientRequestId: crypto.randomUUID(),
    });
  }

  function stepCustomBid(delta: number) {
    if (!myTeam) return;
    const currentVal = Number(customBidInput);
    const base = Number.isFinite(currentVal) && currentVal > 0 ? currentVal : nextRequiredBid;
    const nextVal = Math.max(
      nextRequiredBid,
      Math.min(myTeam.remainingPurse, Math.round(base + delta))
    );
    setCustomBidInput(String(nextVal));
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#E9ECEF] text-[#4A5159]">
        Loading authoritative auction state...
      </div>
    );
  }

  if (snapshot.status === "COMPLETED") {
    return (
      <div className="min-h-screen bg-[#E9ECEF] px-4 py-6 text-[#14171A] lg:px-12 lg:py-8">
        <div className="mx-auto max-w-[1280px] space-y-6">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#14171A] pb-4">
            <h3 className="font-display text-[26px] leading-none">Auction Arena</h3>
            <button
              type="button"
              onClick={onExit}
              className="aa-btn-secondary !h-[40px]"
            >
              Back to room lobby
            </button>
          </div>
          <AuctionResultsView apiUrl={API_URL_FALLBACK(apiUrl)} auctionId={auctionId} />
        </div>
      </div>
    );
  }

  const lot = snapshot.currentLot;
  const leadingTeamName =
    snapshot.teams.find((t) => t.teamId === lot?.highestBidderTeamId)?.name ??
    "No bids yet";

  const activeFormatCode = String(lot?.statsSnapshot?.formatCode ?? "");
  const completenessLabel = String(lot?.statsSnapshot?.completeness ?? "PARTIAL");
  const currentLotOrder =
    (snapshot.completedLots ?? 0) + (lot && lot.status === "ACTIVE" ? 1 : 0);

  const initials = (lot?.playerName ?? "?")
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const mySquad = myTeam?.squad ?? [];

  return (
    <div className="min-h-screen bg-[#E9ECEF] px-4 py-6 text-[#14171A] lg:px-8">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-5">
        {/* Top Bar matching Mockup Page 2 */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[#14171A] pb-4">
          <div className="flex flex-wrap items-center gap-3.5">
            <h3 className="font-display text-[26px] leading-none text-[#14171A]">
              Auction Arena
            </h3>
            <span className="aa-tag">Room {roomCode}</span>
            <span
              className="aa-tag"
              style={{
                background: snapshot.status === "LIVE" ? "#C8102E" : "#14171A",
                color: "#FFFFFF",
              }}
            >
              {snapshot.status}
            </span>
            <span className="aa-muted">
              Lot {currentLotOrder} of {snapshot.totalLots ?? 0}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isHost && (
              <>
                {(snapshot.status === "LOBBY" || snapshot.status === "DRAFT") && (
                  <button
                    type="button"
                    onClick={() => void sendHostControl("START")}
                    className="aa-btn-primary !h-[42px]"
                  >
                    Start auction
                  </button>
                )}
                {snapshot.status === "LIVE" && (
                  <>
                    <button
                      type="button"
                      onClick={() => void sendHostControl("PAUSE")}
                      className="aa-btn-secondary !h-[42px]"
                    >
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendHostControl("SETTLE_LOT")}
                      className="aa-btn-secondary !h-[42px]"
                    >
                      Settle
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendHostControl("MARK_UNSOLD")}
                      className="aa-btn-secondary !h-[42px]"
                    >
                      Mark unsold
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendHostControl("SKIP_LOT")}
                      className="aa-btn-secondary !h-[42px]"
                    >
                      Skip
                    </button>
                  </>
                )}
                {snapshot.status === "PAUSED" && (
                  <button
                    type="button"
                    onClick={() => void sendHostControl("RESUME")}
                    className="aa-btn-primary !h-[42px]"
                  >
                    Resume
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        "End this auction now and finalize results with current squads?"
                      )
                    ) {
                      void sendHostControl("END_AUCTION");
                    }
                  }}
                  className="aa-btn-dark !h-[42px]"
                >
                  End auction
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onExit}
              className="aa-btn-secondary !h-[42px]"
            >
              Lobby
            </button>
          </div>
        </header>

        {statusError && (
          <div
            role="alert"
            className="rounded-[4px] border-2 border-[#C8102E] bg-[#FFF5F5] px-4 py-3 text-sm font-semibold text-[#C8102E]"
          >
            {statusError}
          </div>
        )}

        {/* Main Stage Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          {/* Left Stage: Player Card + Bid Strip + My Current Squad */}
          <div className="flex flex-col gap-5">
            {lot ? (
              <>
                {lot.isUnsoldReauction && (
                  <div className="rounded-[4px] border-2 border-[#14171A] bg-[#FFF8E6] px-4 py-3 text-sm font-semibold text-[#14171A]">
                    Unsold batch re-auction — Only teams below the minimum squad size (
                    {snapshot.rules.minSquadSize}) can bid in this round.
                  </div>
                )}

                {/* Player Feature Card matching Mockup Page 2 */}
                <section className="aa-card flex flex-col gap-6 sm:flex-row">
                  <div className="flex min-h-[190px] w-full shrink-0 flex-col items-center justify-center rounded-[2px] bg-[#14171A] p-4 text-white sm:w-[150px]">
                    <h1 className="font-display text-[68px] leading-none">
                      {initials}
                    </h1>
                    <span className="mt-2 text-center text-[13px] font-semibold uppercase tracking-[0.1em]">
                      {lot.primaryRole.replace("_", " ")}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-[44px] leading-none text-[#14171A]">
                      {lot.playerName}
                    </h2>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {lot.countryCode && <span className="aa-tag">{lot.countryCode}</span>}
                      <span className="aa-tag">{lot.primaryRole}</span>
                      <span className="aa-tag">Base {lot.basePrice}</span>
                      <span className="aa-tag">Stats: {completenessLabel}</span>
                    </div>

                    <div className="my-4 flex flex-wrap gap-2">
                      {FORMAT_BADGES.map((fmt) => {
                        const isActive = fmt.code === activeFormatCode;
                        return (
                          <span
                            key={fmt.code}
                            className={`inline-flex h-9 items-center rounded-[4px] border-2 border-[#14171A] px-3.5 text-sm font-semibold ${
                              isActive
                                ? "bg-[#C8102E] text-white"
                                : "bg-white text-[#4A5159]"
                            }`}
                          >
                            {fmt.label}
                          </span>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
                      <div>
                        <div className="aa-muted">Matches</div>
                        <h3 className="font-display text-[32px] leading-tight">
                          {Number(lot.statsSnapshot?.matches ?? 0).toLocaleString()}
                        </h3>
                      </div>
                      <div>
                        <div className="aa-muted">Innings</div>
                        <h3 className="font-display text-[32px] leading-tight">
                          {Number(lot.statsSnapshot?.innings ?? 0).toLocaleString()}
                        </h3>
                      </div>
                      <div>
                        <div className="aa-muted">Runs</div>
                        <h3 className="font-display text-[32px] leading-tight">
                          {Number(lot.statsSnapshot?.runs ?? 0).toLocaleString()}
                        </h3>
                      </div>
                      <div>
                        <div className="aa-muted">Wickets</div>
                        <h3 className="font-display text-[32px] leading-tight">
                          {Number(lot.statsSnapshot?.wickets ?? 0).toLocaleString()}
                        </h3>
                      </div>
                    </div>

                    <div className="aa-muted mt-3">
                      Source: Cricsheet, Wikipedia. Stats{" "}
                      {completenessLabel.toLowerCase()}.
                    </div>
                  </div>
                </section>

                {/* Bid Action Bar matching Mockup Page 2 */}
                <section className="aa-card flex flex-wrap items-center gap-7 md:flex-nowrap">
                  <div className="min-w-[150px] flex-1">
                    <div className="aa-muted">Current bid</div>
                    <h1 className="font-display text-[56px] leading-none sm:text-[64px]">
                      {lot.currentHighestBid ?? "Opening"}
                    </h1>
                    <div className="aa-muted mt-1">
                      {lot.highestBidderTeamId
                        ? `Held by ${leadingTeamName}`
                        : `Opening at base price ${lot.basePrice}`}
                    </div>
                  </div>

                  <div className="min-w-[110px] text-center">
                    <div className="aa-muted">Time left</div>
                    <h1 className="font-display text-[56px] leading-none text-[#C8102E] sm:text-[64px]">
                      {formatClock(lot.lotEndsAtUtc, clockOffsetMs, nowMs)}
                    </h1>
                  </div>

                  <div className="w-full md:w-[300px]">
                    {userRole === "SPECTATOR" ? (
                      <div className="rounded-[4px] border border-[#C9CED3] bg-[#F8F9FA] px-3 py-3 text-center text-sm text-[#4A5159]">
                        Spectator mode — bidding is read-only.
                      </div>
                    ) : myTeam &&
                      lot.isUnsoldReauction &&
                      myTeam.squadCount >= snapshot.rules.minSquadSize ? (
                      <div className="rounded-[4px] border border-[#1F6B3A] bg-[#F2FBF5] px-3 py-3 text-center text-sm font-medium text-[#1F6B3A]">
                        Minimum squad met ({myTeam.squadCount}/
                        {snapshot.rules.minSquadSize}). Unsold round is reserved for short
                        teams.
                      </div>
                    ) : myTeam ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          submitBid(Number(customBidInput));
                        }}
                        className="flex flex-col gap-2.5"
                      >
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={
                              snapshot.status !== "LIVE" ||
                              Number(customBidInput) <= nextRequiredBid
                            }
                            onClick={() => stepCustomBid(-incrementStep)}
                            className="aa-btn-secondary w-12 shrink-0 !p-0 text-xl"
                            aria-label="Decrease bid"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min={nextRequiredBid}
                            max={myTeam.remainingPurse}
                            step={1}
                            value={customBidInput}
                            onChange={(e) => setCustomBidInput(e.target.value)}
                            aria-label="Your bid"
                            className="aa-input text-center font-semibold"
                          />
                          <button
                            type="button"
                            disabled={
                              snapshot.status !== "LIVE" ||
                              Number(customBidInput) + incrementStep > myTeam.remainingPurse
                            }
                            onClick={() => stepCustomBid(incrementStep)}
                            className="aa-btn-secondary w-12 shrink-0 !p-0 text-xl"
                            aria-label="Increase bid"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="submit"
                          disabled={snapshot.status !== "LIVE"}
                          className="aa-btn-primary w-full"
                        >
                          Place bid
                        </button>
                      </form>
                    ) : (
                      <div className="rounded-[4px] border border-[#C9CED3] bg-[#F8F9FA] px-3 py-3 text-center text-sm text-[#4A5159]">
                        You do not control a bidding team in this auction.
                      </div>
                    )}
                  </div>
                </section>
              </>
            ) : (
              <section className="aa-card py-16 text-center">
                <h2 className="font-display text-[32px]">Ready to begin</h2>
                <p className="aa-muted mt-2">
                  Waiting for the host to start the auction and reveal the first player lot.
                </p>
              </section>
            )}

            {/* Participant's Live Current Squad Panel (explicitly requested) */}
            {myTeam && (
              <section className="aa-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#C9CED3] pb-3">
                  <div>
                    <h3 className="font-display text-[24px] leading-none">
                      Your current squad — {myTeam.name}
                    </h3>
                    <div className="aa-muted mt-1">
                      Purse left: <strong className="text-[#14171A]">{myTeam.remainingPurse}</strong>{" "}
                      &nbsp;|&nbsp; Squad:{" "}
                      <strong className="text-[#14171A]">
                        {myTeam.squadCount}/{snapshot.rules.maxSquadSize}
                      </strong>{" "}
                      (Min {snapshot.rules.minSquadSize})
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(snapshot.rules.roleQuotas).map(([role, quota]) => {
                      const count = myTeam.roleCounts[role] ?? 0;
                      const met = count >= quota.min;
                      return (
                        <span
                          key={role}
                          className="aa-tag"
                          style={
                            met
                              ? { borderColor: "#1F6B3A", color: "#1F6B3A" }
                              : undefined
                          }
                        >
                          {role}: {count}
                          {quota.min > 0 ? `/${quota.min}` : ""}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {mySquad.length === 0 ? (
                  <p className="aa-muted pt-3">
                    No players signed yet. Bought players will appear here immediately after each lot closes.
                  </p>
                ) : (
                  <div className="mt-2 max-h-[240px] overflow-y-auto">
                    <table className="aa-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Player</th>
                          <th>Role</th>
                          <th className="!text-right">Price</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mySquad.map((player, index) => (
                          <tr key={player.auctionPlayerId}>
                            <td className="text-[#4A5159]">{index + 1}</td>
                            <td className="font-semibold">{player.playerName}</td>
                            <td>
                              <span className="aa-tag">{player.primaryRole}</span>
                            </td>
                            <td className="!text-right font-semibold">
                              {player.finalPrice}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* Right Sidebar: Teams & Bids matching Mockup Page 2 */}
          <aside className="flex flex-col gap-5">
            <div className="aa-card">
              <h3 className="font-display mb-1.5 text-[22px]">Teams</h3>
              <table className="aa-table">
                <thead>
                  <tr>
                    <th>Team</th>
                    <th>Purse</th>
                    <th>Squad</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.teams.map((team) => {
                    const isMine = team.ownerUserId === userId;
                    return (
                      <tr
                        key={team.teamId}
                        style={isMine ? { backgroundColor: "#F8F9FA" } : undefined}
                      >
                        <td className="font-semibold">
                          {team.name}
                          {isMine ? " (You)" : ""}
                          {team.isBot ? " (Bot)" : ""}
                        </td>
                        <td>{team.remainingPurse}</td>
                        <td>
                          {team.squadCount}/{snapshot.rules.maxSquadSize}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="aa-card flex-1">
              <h3 className="font-display mb-2.5 text-[22px]">Bids</h3>
              {bidHistory.length === 0 ? (
                <div className="text-[15px] leading-relaxed">
                  {lot ? (
                    <span className="aa-muted">Opened at {lot.basePrice}</span>
                  ) : (
                    <span className="aa-muted">No active lot yet.</span>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 text-[15px] leading-relaxed">
                  {bidHistory.map((item, idx) => (
                    <div
                      key={`${item.sequenceNumber}-${idx}`}
                      className={`flex items-center justify-between ${
                        idx === 0 ? "font-bold text-[#14171A]" : "text-[#2B3036]"
                      }`}
                    >
                      <span>{item.teamName}</span>
                      <span>{item.amount}</span>
                    </div>
                  ))}
                  {lot && (
                    <div className="aa-muted pt-1">Opened at {lot.basePrice}</div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function API_URL_FALLBACK(url: string) {
  return url || "http://localhost:4001";
}
