"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { BrandLogo } from "@/components/BrandLogo";
import { RoomWorkspace, type GuestSession } from "@/components/RoomWorkspace";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4001";
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4001";
const SESSION_STORAGE_KEY = "auctionArenaGuestSession";

export default function HomePage() {
  const [roomName, setRoomName] = useState("");
  const [hostName, setHostName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [guestName, setGuestName] = useState("");
  const [asSpectator, setAsSpectator] = useState(false);
  const [activeModal, setActiveModal] = useState<"create" | "join" | null>(null);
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
        body: JSON.stringify({ roomName, hostDisplayName: hostName }),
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
          roomCode: joinCode,
          displayName: guestName,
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
    <div className="min-h-screen bg-[#F4F6FB] text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xl">
          {/* Top Navigation Bar */}
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-4 sm:px-10">
            <BrandLogo variant="light" />
            <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
              <a href="#top" className="text-slate-900 hover:text-[#4F75E8]">
                Home
              </a>
              <a href="#how-it-works" className="hover:text-[#4F75E8]">
                How it Works
              </a>
              <a href="#about" className="hover:text-[#4F75E8]">
                About
              </a>
            </nav>
            <button
              type="button"
              onClick={() => setActiveModal("create")}
              className="rounded-full bg-[#0F172A] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              Get Started →
            </button>
          </header>

          {/* Hero Section */}
          <section
            id="top"
            className="relative grid grid-cols-1 items-center gap-8 px-6 py-12 sm:px-10 lg:grid-cols-12 lg:py-16"
          >
            <div className="z-10 lg:col-span-6">
              <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
                Auction<span className="text-[#4F75E8]">Arena</span>
              </h1>
              <p className="mt-3 text-lg font-bold text-slate-800 sm:text-xl">
                Your Private Cricket Auction Platform
              </p>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600 sm:text-base">
                Create rooms, invite your friends, and build dream teams across Test, ODI,
                T20I, and Franchise T20 in real time.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setActiveModal("create");
                  }}
                  className="rounded-full bg-[#0F172A] px-6 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-slate-800"
                >
                  Create Room →
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setActiveModal("join");
                  }}
                  className="rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                >
                  Join Room
                </button>
              </div>

              <div className="mt-8 flex items-center gap-3 text-xs text-slate-500">
                <div className="flex -space-x-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-[10px] font-bold text-white">
                    N
                  </span>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-[10px] font-bold text-white">
                    A
                  </span>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-amber-500 text-[10px] font-bold text-white">
                    P
                  </span>
                </div>
                <span>Men&apos;s International &amp; IPL • 355+ verified players &amp; legends</span>
              </div>
            </div>

            {/* Stadium Visual Accent (SVG/CSS artwork, zero external copyrighted assets) */}
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#273D73] p-8 text-white shadow-lg lg:col-span-6">
              <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full bg-[#4F75E8]/30 blur-2xl" />
              <div className="pointer-events-none absolute -bottom-10 left-10 h-44 w-44 rounded-full bg-emerald-400/20 blur-2xl" />
              <div className="relative space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Server-Authoritative Real-Time Bidding
                </div>
                <div className="rounded-xl border border-white/15 bg-white/5 p-4 backdrop-blur-sm">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>TEST • ODI • T20I • IPL</span>
                    <span className="font-mono text-amber-300">LIVE SYNC</span>
                  </div>
                  <div className="mt-3 text-lg font-bold">
                    Best T20I Players • All-Time Test Legends
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    Configure purses, primary-role quotas, pace &amp; spin counts, custom bid
                    amounts, and optional AI bot teams.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Inline Create / Join Forms */}
          <section className="border-t border-slate-100 bg-slate-50/70 px-6 py-8 sm:px-10">
            {error && (
              <div
                role="alert"
                className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <form
                onSubmit={handleCreateRoom}
                className={`rounded-2xl border bg-white p-6 shadow-sm transition ${
                  activeModal === "create"
                    ? "border-[#4F75E8] ring-2 ring-[#4F75E8]/20"
                    : "border-slate-200"
                }`}
              >
                <h2 className="text-base font-bold text-slate-900">Create Auction Room</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Start as Host and receive a shareable room code for your friends.
                </p>
                <div className="mt-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Room Name
                    </label>
                    <input
                      required
                      minLength={2}
                      maxLength={80}
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="Dream XI"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#4F75E8] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Your Display Name
                    </label>
                    <input
                      required
                      minLength={2}
                      maxLength={40}
                      value={hostName}
                      onChange={(e) => setHostName(e.target.value)}
                      placeholder="Naman"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#4F75E8] focus:bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    {loading ? "Creating..." : "Create Room →"}
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleJoinRoom}
                className={`rounded-2xl border bg-white p-6 shadow-sm transition ${
                  activeModal === "join"
                    ? "border-[#4F75E8] ring-2 ring-[#4F75E8]/20"
                    : "border-slate-200"
                }`}
              >
                <h2 className="text-base font-bold text-slate-900">Join with Room Code</h2>
                <p className="mt-1 text-xs text-slate-500">
                  No signup required — enter a room code to bid or spectate live.
                </p>
                <div className="mt-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Room Code
                    </label>
                    <input
                      required
                      minLength={4}
                      maxLength={16}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="7F9K2Q"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm uppercase tracking-wider text-slate-900 outline-none focus:border-[#4F75E8] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Your Display Name
                    </label>
                    <input
                      required
                      minLength={2}
                      maxLength={40}
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Aryan"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#4F75E8] focus:bg-white"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={asSpectator}
                      onChange={(e) => setAsSpectator(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Join as read-only spectator
                  </label>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    {loading ? "Joining..." : "Join Room →"}
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* How It Works & About */}
          <section
            id="how-it-works"
            className="grid grid-cols-1 gap-6 border-t border-slate-100 px-6 py-8 sm:grid-cols-3 sm:px-10"
          >
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#4F75E8]">
                01 • Configure
              </span>
              <h3 className="mt-1 text-sm font-bold text-slate-900">
                Pick Presets or Customise Pools
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Choose Best T20I, Best Test, All-Time Legends, or specify exact Batter,
                Pace, Spin, All-rounder, and Keeper counts.
              </p>
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#4F75E8]">
                02 • Bid Live
              </span>
              <h3 className="mt-1 text-sm font-bold text-slate-900">
                Quick Steppers or Custom Bids
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Bid with the `- / +` stepper or enter any custom amount. All purse,
                reserve, and role quota rules are validated on the server.
              </p>
            </div>
            <div id="about">
              <span className="text-xs font-bold uppercase tracking-wider text-[#4F75E8]">
                03 • Compare &amp; Share
              </span>
              <h3 className="mt-1 text-sm font-bold text-slate-900">
                Transparent Results &amp; Awards
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Review team spend breakdowns, Top Buys, quota compliance, tunable team
                ratings, and shareable results links.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
