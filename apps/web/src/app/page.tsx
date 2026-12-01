"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { RoomWorkspace, type GuestSession } from "@/components/RoomWorkspace";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4001";
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4001";
const SESSION_STORAGE_KEY = "auctionArenaGuestSession";

export default function HomePage() {
  const [roomName, setRoomName] = useState("Dream XI");
  const [hostName, setHostName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [guestName, setGuestName] = useState("");
  const [asSpectator, setAsSpectator] = useState(false);
  const [session, setSession] = useState<GuestSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        setSession(JSON.parse(saved) as GuestSession);
      }
    } catch {
      // Ignore corrupt localStorage data
    }
  }, []);

  function saveSession(next: GuestSession | null) {
    setSession(next);
    try {
      if (next) {
        window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomName: roomName.trim() || "Dream XI",
          hostDisplayName: hostName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message ?? "Unable to create room.");
      }
      saveSession(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  async function handleJoinRoom(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: joinCode.trim(),
          displayName: guestName.trim(),
          asSpectator,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message ?? "Unable to join room.");
      }
      saveSession(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  if (session) {
    return (
      <RoomWorkspace
        apiUrl={API_URL}
        socketUrl={SOCKET_URL}
        session={session}
        onLeave={() => saveSession(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#E9ECEF] text-[#14171A]">
      <div className="mx-auto flex min-h-screen max-w-[1280px] flex-col px-6 py-8 lg:px-16 lg:py-10">
        {/* Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#14171A] pb-4">
          <h3 className="font-display text-[28px] leading-none tracking-tight text-[#14171A]">
            Auction Arena
          </h3>
          <span className="aa-muted">Private cricket auctions for your group</span>
        </header>

        {/* Main Split */}
        <main className="flex flex-1 flex-col justify-center py-8 lg:flex-row lg:items-center lg:gap-[72px]">
          <div className="flex-1">
            <h1 className="font-display text-6xl leading-[0.95] text-[#14171A] sm:text-8xl lg:text-[92px]">
              Bid for your
              <br />
              playing XI.
            </h1>
            <p className="mt-6 max-w-[520px] text-lg leading-[1.5] text-[#2B3036] sm:text-[20px]">
              Open a room, send friends the code, build a pool of real international and
              franchise players, and bid live.
            </p>
          </div>

          <div className="mt-8 flex w-full flex-col gap-5 lg:mt-0 lg:w-[440px]">
            {error && (
              <div
                role="alert"
                className="rounded-[4px] border-2 border-[#C8102E] bg-[#FFF5F5] px-4 py-3 text-sm font-medium text-[#C8102E]"
              >
                {error}
              </div>
            )}

            <form
              onSubmit={handleCreateRoom}
              className="aa-card flex flex-col gap-3.5"
            >
              <h2 className="font-display text-[28px] leading-none text-[#14171A]">
                Host a room
              </h2>
              <label className="block text-sm font-semibold text-[#14171A]">
                Your name
                <input
                  required
                  minLength={2}
                  maxLength={40}
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  placeholder="Devansh"
                  className="aa-input mt-1.5"
                />
              </label>
              <label className="block text-sm font-semibold text-[#14171A]">
                Room name
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Dream XI"
                  className="aa-input mt-1.5"
                />
              </label>
              <button
                type="submit"
                disabled={loading}
                className="aa-btn-primary w-full"
              >
                {loading ? "Creating..." : "Create room"}
              </button>
            </form>

            <form
              onSubmit={handleJoinRoom}
              className="aa-card flex flex-col gap-3.5"
            >
              <h2 className="font-display text-[28px] leading-none text-[#14171A]">
                Join a room
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-[#14171A]">
                  Your name
                  <input
                    required
                    minLength={2}
                    maxLength={40}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Aryan"
                    className="aa-input mt-1.5"
                  />
                </label>
                <label className="block text-sm font-semibold text-[#14171A]">
                  Room code
                  <input
                    required
                    minLength={4}
                    maxLength={16}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="7F9K2Q"
                    className="aa-input mt-1.5 uppercase tracking-[3px]"
                  />
                </label>
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setAsSpectator(false)}
                  className={`flex-1 ${
                    !asSpectator ? "aa-btn-primary !h-[44px]" : "aa-btn-secondary"
                  }`}
                >
                  Bidder
                </button>
                <button
                  type="button"
                  onClick={() => setAsSpectator(true)}
                  className={`flex-1 ${
                    asSpectator ? "aa-btn-primary !h-[44px]" : "aa-btn-secondary"
                  }`}
                >
                  Spectator
                </button>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="aa-btn-secondary w-full"
              >
                {loading ? "Joining..." : "Join"}
              </button>
            </form>
          </div>
        </main>

        {/* Footer */}
        <footer className="aa-muted border-t-2 border-[#14171A] pt-3.5">
          864 players &nbsp;|&nbsp; Test, ODI, T20I and Franchise T20 &nbsp;|&nbsp; Match data from
          Cricsheet and Wikipedia
        </footer>
      </div>
    </div>
  );
}
