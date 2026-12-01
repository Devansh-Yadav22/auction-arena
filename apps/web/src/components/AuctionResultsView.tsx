"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  AuctionResultsSummary,
  ScoringWeights,
} from "@auction-arena/shared";

interface AuctionResultsViewProps {
  apiUrl: string;
  auctionId: string;
}

const DONUT_COLORS = ["#4F75E8", "#F59E0B", "#10B981", "#A855F7", "#EC4899", "#06B6D4"];

export function AuctionResultsView({ apiUrl, auctionId }: AuctionResultsViewProps) {
  const [results, setResults] = useState<AuctionResultsSummary | null>(null);
  const [weights, setWeights] = useState<ScoringWeights>({
    battingRunWeight: 0.02,
    bowlingWicketWeight: 2.5,
    quotaComplianceBonus: 25,
    balanceBonusPerRole: 10,
    purseEfficiencyWeight: 0.02,
  });
  const [showWeights, setShowWeights] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadResults = useCallback(
    async (customWeights?: ScoringWeights) => {
      try {
        const res = await fetch(
          `${apiUrl}/api/auctions/${auctionId}/results`,
          customWeights
            ? {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(customWeights),
              }
            : undefined
        );
        if (!res.ok) {
          throw new Error("Unable to load auction results.");
        }
        const data = (await res.json()) as AuctionResultsSummary;
        setResults(data);
        setWeights(data.scoringWeights);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load results.");
      }
    },
    [apiUrl, auctionId]
  );

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  async function handleCopyShareLink() {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/results/${auctionId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!results) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-sm">
        Calculating team summaries, rankings, and awards...
      </div>
    );
  }

  const totalSpendAllTeams = results.teams.reduce((acc, t) => acc + t.totalSpent, 0);
  const topBuys = [...results.soldPlayers]
    .sort((a, b) => b.finalPrice - a.finalPrice)
    .slice(0, 3);

  // Build SVG donut segments based on each team's share of total auction spend.
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;
  const donutSegments = results.teams.map((team, idx) => {
    const fraction =
      totalSpendAllTeams > 0
        ? team.totalSpent / totalSpendAllTeams
        : 1 / Math.max(1, results.teams.length);
    const dashLength = fraction * circumference;
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      teamId: team.teamId,
      name: team.name,
      totalSpent: team.totalSpent,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      dashArray: `${dashLength} ${circumference}`,
      dashOffset,
    };
  });

  return (
    <div className="space-y-6 text-slate-900">
      {/* Header Card (Matches Bottom-Left Mockup) */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-2xl">
            🏆
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900">Auction Results</h2>
            <p className="text-xs text-slate-500">
              {results.auctionName} • {results.formatCode} • Room {results.roomCode}
            </p>
          </div>
        </div>

        <div className="no-print flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowWeights((v) => !v)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {showWeights ? "Hide Weights" : "Tune Scoring Weights"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {copied ? "Share Link Copied!" : "Share Results"}
          </button>
        </div>
      </div>

      {/* 3-Card Summary Row: Team Breakdown Donut + Top Buys + Celebration Card */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">Team Breakdown</h3>
          <div className="mt-4 flex items-center gap-4">
            <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0 -rotate-90">
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="16"
              />
              {donutSegments.map((seg) => (
                <circle
                  key={seg.teamId}
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="16"
                  strokeDasharray={seg.dashArray}
                  strokeDashoffset={seg.dashOffset}
                />
              ))}
            </svg>
            <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
              {donutSegments.map((seg) => (
                <li key={seg.teamId} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 truncate text-slate-700">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate font-medium">{seg.name}</span>
                  </span>
                  <span className="font-mono font-bold text-slate-900">
                    {seg.totalSpent}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">Top Buys</h3>
          {topBuys.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No players sold in this auction.</p>
          ) : (
            <ol className="mt-4 space-y-2.5 text-xs">
              {topBuys.map((p, idx) => (
                <li
                  key={p.auctionPlayerId}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
                >
                  <span className="flex items-center gap-2.5">
                    <span className="font-mono font-bold text-slate-400">{idx + 1}</span>
                    <span className="font-semibold text-slate-900">{p.playerName}</span>
                  </span>
                  <span className="font-mono font-bold text-[#0F172A]">
                    {p.finalPrice}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="flex flex-col items-center justify-center rounded-3xl border border-amber-200/70 bg-gradient-to-b from-[#FAF5EA] to-white p-5 text-center shadow-sm">
          <div className="text-4xl">🏆</div>
          <h3 className="mt-2 text-lg font-extrabold text-slate-900">
            Auction Complete!
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            {results.soldPlayers.length} sold • {results.unsoldPlayers.length} unsold •{" "}
            {results.teams.length} teams
          </p>
        </div>
      </div>

      {showWeights && (
        <div className="no-print rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900">
            Configurable Scoring Weights
          </h4>
          <p className="mt-1 text-xs text-slate-500">{results.methodologyNote}</p>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
            {(
              [
                ["battingRunWeight", "Pts / Run", 0.01],
                ["bowlingWicketWeight", "Pts / Wicket", 0.5],
                ["quotaComplianceBonus", "Quota Bonus", 5],
                ["balanceBonusPerRole", "Role Balance", 1],
                ["purseEfficiencyWeight", "Pts / Purse Left", 0.01],
              ] as const
            ).map(([key, label, step]) => (
              <div key={key}>
                <label className="block text-xs font-medium text-slate-600">{label}</label>
                <input
                  type="number"
                  step={step}
                  min={0}
                  value={weights[key]}
                  onChange={(e) =>
                    setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-900"
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadResults(weights)}
            className="mt-4 rounded-xl bg-[#4F75E8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-600"
          >
            Recalculate Rankings
          </button>
        </div>
      )}

      {results.awards.length > 0 && (
        <section>
          <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
            Awards
          </h4>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {results.awards.map((award) => (
              <div
                key={award.awardKey}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-600">
                  {award.title}
                </div>
                <div className="mt-1 text-base font-extrabold text-slate-900">
                  {award.winnerName}
                </div>
                <div className="text-xs font-semibold text-[#4F75E8]">
                  {award.teamName} • {award.metricLabel}
                </div>
                <p className="mt-2 text-xs text-slate-500">{award.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <h4 className="text-sm font-bold text-slate-900">
          Team Comparisons &amp; Transparent Rankings
        </h4>
        <p className="mt-1 text-xs text-slate-500">{results.methodologyNote}</p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">Rank</th>
                <th className="py-2 pr-3">Team</th>
                <th className="py-2 pr-3">Squad</th>
                <th className="py-2 pr-3">Purse Left</th>
                <th className="py-2 pr-3">Quotas</th>
                <th className="py-2 pr-3">Bat / Bowl</th>
                <th className="py-2 pr-3">Bonuses</th>
                <th className="py-2 text-right">Total Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {results.teams.map((team) => (
                <tr key={team.teamId} className="text-slate-700">
                  <td className="py-2.5 pr-3 font-mono font-bold text-[#4F75E8]">
                    #{team.rank}
                  </td>
                  <td className="py-2.5 pr-3 font-bold text-slate-900">
                    {team.name} {team.isBot ? "(Bot)" : ""}
                  </td>
                  <td className="py-2.5 pr-3">{team.squadCount}</td>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-emerald-700">
                    {team.remainingPurse}
                  </td>
                  <td className="py-2.5 pr-3">
                    {team.quotaCompliant ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Compliant
                      </span>
                    ) : (
                      <span
                        title={team.quotaViolations.join(" ")}
                        className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800"
                      >
                        {team.quotaViolations.length} issue(s)
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {team.scoreBreakdown.battingScore} / {team.scoreBreakdown.bowlingScore}
                  </td>
                  <td className="py-2.5 pr-3">
                    {team.scoreBreakdown.complianceBonus +
                      team.scoreBreakdown.balanceBonus +
                      team.scoreBreakdown.purseEfficiencyBonus}
                  </td>
                  <td className="py-2.5 text-right font-mono font-extrabold text-slate-900">
                    {team.scoreBreakdown.totalScore}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {results.teams.map((team) => (
          <div
            key={team.teamId}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-900">
                #{team.rank} {team.name}
              </h4>
              <span className="text-xs text-slate-500">
                Spent: {team.totalSpent} • Left: {team.remainingPurse}
              </span>
            </div>
            {!team.quotaCompliant && (
              <ul className="mt-2 space-y-1 text-xs text-amber-700">
                {team.quotaViolations.map((v, i) => (
                  <li key={i}>• {v}</li>
                ))}
              </ul>
            )}
            <ul className="mt-3 space-y-1.5 text-xs">
              {team.squad.length === 0 ? (
                <li className="text-slate-400">No players signed.</li>
              ) : (
                team.squad.map((p) => (
                  <li
                    key={p.auctionPlayerId}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
                  >
                    <span>
                      <strong className="text-slate-900">{p.playerName}</strong>{" "}
                      <span className="text-[#4F75E8]">({p.primaryRole})</span>
                    </span>
                    <span className="font-mono font-bold text-emerald-700">
                      {p.finalPrice}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>
        ))}
      </section>

      {results.unsoldPlayers.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Unsold / Skipped Players ({results.unsoldPlayers.length})
          </h4>
          <div className="mt-3 flex flex-wrap gap-2">
            {results.unsoldPlayers.map((u) => (
              <span
                key={u.auctionPlayerId}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
              >
                {u.playerName} ({u.primaryRole}) — {u.reason}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
