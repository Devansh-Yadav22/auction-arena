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
import { BrandLogo } from "./BrandLogo";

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

function formatClock(
  lotEndsAtUtc: string | null,
  clockOffsetMs: number,
  nowMs: number
): string {
  if (!lotEndsAtUtc) return "00:00:00";
  const serverNow = nowMs + clockOffsetMs;
  const totalSec = Math.max(0, Math.ceil((Date.parse(lotEndsAtUtc) - serverNow) / 1000));
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, "0");
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${hrs}:${mins}:${secs}`;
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
  const [stepperBid, setStepperBid] = useState<number>(0);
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
      setStepperBid(nextRequiredBid);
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
        `Custom bid must be a whole number >= minimum required bid (${nextRequiredBid}).`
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

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1221] text-slate-300">
        Loading authoritative auction state...
      </div>
    );
  }

  if (snapshot.status === "COMPLETED") {
    return (
      <div className="min-h-screen bg-[#F4F6FB] p-4 sm:p-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="no-print flex items-center justify-between">
            <BrandLogo variant="light" />
            <button
              type="button"
              onClick={onExit}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
            >
              ← Back to Room Lobby
            </button>
          </div>
          <AuctionResultsView apiUrl={apiUrl} auctionId={auctionId} />
        </div>
      </div>
    );
  }

  const leadingTeamName =
    snapshot.teams.find((t) => t.teamId === snapshot.currentLot?.highestBidderTeamId)
      ?.name ?? "No bids yet";

  return (
    <div className="min-h-screen bg-[#0B1221] px-4 py-5 text-white sm:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Top Live Header (Matches Middle-Right Mockup) */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#111A2E] px-5 py-3.5 shadow-lg">
          <div className="flex flex-wrap items-center gap-4">
            <BrandLogo variant="dark" size="sm" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-400">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
              {snapshot.status}
            </span>
            <span className="text-xs font-medium text-slate-300">
              Room: <strong className="font-mono text-white">{roomCode}</strong>
            </span>
            <span className="text-xs text-slate-400">
              Lot {snapshot.completedLots ?? 0}/{snapshot.totalLots ?? 0}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Time Left
              </div>
              <div className="font-mono text-lg font-bold text-rose-400">
                {formatClock(snapshot.currentLot?.lotEndsAtUtc ?? null, clockOffsetMs, nowMs)}
              </div>
            </div>
            <button
              type="button"
              onClick={onExit}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              Lobby
            </button>
          </div>
        </header>

        {statusError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-200"
          >
            {statusError}
          </div>
        )}

        {isHost && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#111A2E] px-4 py-3">
            <span className="mr-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              Host Controls
            </span>
            {(snapshot.status === "LOBBY" || snapshot.status === "DRAFT") && (
              <button
                type="button"
                onClick={() => void sendHostControl("START")}
                className="rounded-xl bg-emerald-400 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-300"
              >
                Start Auction
              </button>
            )}
            {snapshot.status === "LIVE" && (
              <>
                <button
                  type="button"
                  onClick={() => void sendHostControl("PAUSE")}
                  className="rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  Pause
                </button>
                <button
                  type="button"
                  onClick={() => void sendHostControl("SETTLE_LOT")}
                  className="rounded-xl bg-[#4F75E8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                >
                  Sell / Settle Lot
                </button>
                <button
                  type="button"
                  onClick={() => void sendHostControl("MARK_UNSOLD")}
                  className="rounded-xl border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  Mark Unsold
                </button>
                <button
                  type="button"
                  onClick={() => void sendHostControl("SKIP_LOT")}
                  className="rounded-xl border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10"
                >
                  Skip Lot
                </button>
              </>
            )}
            {snapshot.status === "PAUSED" && (
              <button
                type="button"
                onClick={() => void sendHostControl("RESUME")}
                className="rounded-xl bg-emerald-400 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-300"
              >
                Resume Auction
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
              className="ml-auto rounded-xl border border-rose-400/50 bg-rose-500/20 px-3.5 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/35"
            >
              End Auction
            </button>
          </div>
        )}

        {/* Main Stage + Bid History Timeline */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Player Card & Bidding Controls */}
          <section className="rounded-3xl border border-white/10 bg-[#111A2E] p-6 shadow-xl lg:col-span-8">
            {snapshot.currentLot ? (
              <div className="space-y-6">
                {snapshot.currentLot.isUnsoldReauction && (
                  <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-xs font-semibold text-amber-200">
                    Unsold Batch Re-Auction — Only teams short of minimum squad (
                    {snapshot.rules.minSquadSize}) can bid on these unsold players.
                  </div>
                )}
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-12">
                  {/* Neutral Stylized Player Avatar Card */}
                  <div className="flex flex-col items-center justify-between rounded-2xl border border-white/10 bg-gradient-to-b from-[#1E2E52] to-[#0E172A] p-5 sm:col-span-5">
                    <div className="flex w-full items-center justify-between text-[11px] font-semibold text-slate-300">
                      <span>{snapshot.currentLot.primaryRole}</span>
                      <span>
                        {String(snapshot.currentLot.statsSnapshot?.formatCode ?? "")}
                      </span>
                    </div>
                    <div className="my-4 flex h-28 w-28 items-center justify-center rounded-full border-2 border-[#4F75E8]/50 bg-[#0B1221] text-3xl font-extrabold tracking-tight text-white shadow-inner">
                      {snapshot.currentLot.playerName
                        .split(" ")
                        .map((part) => part[0])
                        .slice(0, 2)
                        .join("")}
                    </div>
                    <div className="w-full rounded-xl bg-black/30 px-3 py-2 text-center text-[11px] text-slate-300">
                      M: {String(snapshot.currentLot.statsSnapshot?.matches ?? 0)} • R:{" "}
                      {String(snapshot.currentLot.statsSnapshot?.runs ?? 0)} • W:{" "}
                      {String(snapshot.currentLot.statsSnapshot?.wickets ?? 0)}
                    </div>
                  </div>

                  {/* Player Info + Base / Current Bid / Leading Bidder */}
                  <div className="flex flex-col justify-between space-y-4 sm:col-span-7">
                    <div>
                      <h2 className="text-3xl font-extrabold tracking-tight text-white">
                        {snapshot.currentLot.playerName}
                      </h2>
                      <p className="mt-1 text-sm text-slate-300">
                        {snapshot.currentLot.primaryRole} • Coverage:{" "}
                        <span className="text-amber-300">
                          {String(
                            snapshot.currentLot.statsSnapshot?.completeness ?? "PARTIAL"
                          )}
                        </span>
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl border border-white/10 bg-[#0B1221] p-4">
                        <div className="text-xs text-slate-400">Base Price</div>
                        <div className="mt-1 font-mono text-2xl font-bold text-white">
                          {snapshot.currentLot.basePrice}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-lime-400/70 bg-lime-400/5 p-4 shadow-[0_0_24px_rgba(163,230,53,0.12)]">
                        <div className="flex items-center justify-between text-xs text-lime-300">
                          <span>Current Bid</span>
                          <span>↗</span>
                        </div>
                        <div className="mt-1 font-mono text-2xl font-bold text-lime-300">
                          {snapshot.currentLot.currentHighestBid ?? "Opening"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0B1221] p-3.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
                        {leadingTeamName.slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Leading Bidder</div>
                        <div className="text-sm font-semibold text-white">
                          {leadingTeamName}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bid Controls: - / + Stepper Pill + Custom Bid Amount Input */}
                {userRole === "SPECTATOR" ? (
                  <div className="rounded-2xl border border-white/10 bg-[#0B1221] px-4 py-3 text-center text-xs text-slate-400">
                    Spectator mode: bidding controls are read-only.
                  </div>
                ) : myTeam &&
                  snapshot.currentLot.isUnsoldReauction &&
                  myTeam.squadCount >= snapshot.rules.minSquadSize ? (
                  <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-center text-xs text-emerald-200">
                    Your team ({myTeam.name}) already reached minimum squad size (
                    {myTeam.squadCount}/{snapshot.rules.minSquadSize}). This unsold
                    re-auction round is open only for teams still short of players.
                  </div>
                ) : myTeam ? (
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0B1221] p-4">
                    {/* Primary Stepper Row (- | Bid Amount | +) */}
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={
                          snapshot.status !== "LIVE" || stepperBid <= nextRequiredBid
                        }
                        onClick={() =>
                          setStepperBid((prev) =>
                            Math.max(nextRequiredBid, prev - incrementStep)
                          )
                        }
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-xl font-bold text-white hover:bg-white/10 disabled:opacity-40"
                        aria-label="Decrease bid"
                      >
                        −
                      </button>

                      <button
                        type="button"
                        disabled={snapshot.status !== "LIVE"}
                        onClick={() => submitBid(stepperBid)}
                        className="h-12 flex-1 rounded-xl bg-[#F5E9D3] px-4 text-base font-extrabold text-[#0F172A] shadow transition hover:bg-[#ebd9b8] disabled:opacity-40"
                      >
                        Bid {stepperBid}
                      </button>

                      <button
                        type="button"
                        disabled={
                          snapshot.status !== "LIVE" ||
                          stepperBid + incrementStep > myTeam.remainingPurse
                        }
                        onClick={() =>
                          setStepperBid((prev) =>
                            Math.min(myTeam.remainingPurse, prev + incrementStep)
                          )
                        }
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-xl font-bold text-white hover:bg-white/10 disabled:opacity-40"
                        aria-label="Increase bid"
                      >
                        +
                      </button>
                    </div>

                    {/* Custom Bid Amount Option */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitBid(Number(customBidInput));
                      }}
                      className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3"
                    >
                      <label className="text-xs font-medium text-slate-300">
                        Custom Bid:
                      </label>
                      <input
                        type="number"
                        min={nextRequiredBid}
                        max={myTeam.remainingPurse}
                        value={customBidInput}
                        onChange={(e) => setCustomBidInput(e.target.value)}
                        placeholder={`Min ${nextRequiredBid}`}
                        className="w-36 rounded-xl border border-white/15 bg-[#111A2E] px-3 py-2 font-mono text-sm text-white outline-none focus:border-lime-400"
                      />
                      <button
                        type="submit"
                        disabled={snapshot.status !== "LIVE"}
                        className="rounded-xl bg-[#4F75E8] px-4 py-2 text-xs font-bold text-white transition hover:bg-blue-500 disabled:opacity-40"
                      >
                        Place Custom Bid
                      </button>
                      <span className="ml-auto text-xs text-slate-400">
                        {myTeam.name} • Purse:{" "}
                        <strong className="text-lime-300">{myTeam.remainingPurse}</strong>{" "}
                        • Squad: {myTeam.squadCount}/{snapshot.rules.maxSquadSize}
                      </span>
                    </form>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-[#0B1221] px-4 py-3 text-xs text-slate-400">
                    You do not own a team in this auction.
                  </div>
                )}
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-slate-400">
                Waiting for host to start the auction and reveal the first lot.
              </div>
            )}
          </section>

          {/* Right Rail: Bid History Timeline (Matches Middle-Right Mockup) */}
          <aside className="rounded-3xl border border-white/10 bg-[#111A2E] p-5 shadow-xl lg:col-span-4">
            <h3 className="text-sm font-bold text-white">Bid History</h3>
            {bidHistory.length === 0 ? (
              <p className="mt-4 text-xs text-slate-400">
                No bids placed on this lot yet.
              </p>
            ) : (
              <ol className="relative mt-4 space-y-4 border-l border-white/15 pl-5">
                {bidHistory.map((item, idx) => (
                  <li key={`${item.sequenceNumber}-${idx}`} className="relative">
                    <span
                      className={`absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full ${
                        idx === 0
                          ? "bg-lime-400 shadow-[0_0_8px_rgba(163,230,53,0.9)]"
                          : "bg-slate-500"
                      }`}
                    />
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`font-mono font-bold ${
                          idx === 0 ? "text-lime-300" : "text-slate-200"
                        }`}
                      >
                        {item.amount}
                      </span>
                      <span className="text-slate-300">{item.teamName}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>

        {/* Team Purses & Squads Strip */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {snapshot.teams.map((team) => (
            <div
              key={team.teamId}
              className="rounded-2xl border border-white/10 bg-[#111A2E] p-4 text-xs"
            >
              <div className="flex items-center justify-between font-bold text-white">
                <span>
                  {team.name} {team.isBot ? "(Bot)" : ""}
                </span>
                <span className="font-mono text-lime-300">{team.remainingPurse}</span>
              </div>
              <div className="mt-1.5 text-slate-400">
                Squad {team.squadCount}/{snapshot.rules.maxSquadSize} •{" "}
                {Object.entries(team.roleCounts)
                  .map(([r, c]) => `${r}:${c}`)
                  .join(", ") || "Empty"}
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
