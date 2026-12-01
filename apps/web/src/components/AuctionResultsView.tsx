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

export function AuctionResultsView({ apiUrl, auctionId }: AuctionResultsViewProps) {
  const [results, setResults] = useState<AuctionResultsSummary | null>(null);
  const [weights, setWeights] = useState<ScoringWeights>({
    battingRunWeight: 0.02,
    bowlingWicketWeight: 2.5,
    quotaComplianceBonus: 25,
    balanceBonusPerRole: 10,
    purseEfficiencyWeight: 0.02,
  });
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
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
        if (!customWeights) {
          setWeights(data.scoringWeights);
        }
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

  function updateWeight(key: keyof ScoringWeights, value: number) {
    const next = { ...weights, [key]: value };
    setWeights(next);
    void loadResults(next);
  }

  if (error) {
    return (
      <div className="rounded-[4px] border-2 border-[#C8102E] bg-[#FFF5F5] px-4 py-3 text-sm font-medium text-[#C8102E]">
        {error}
      </div>
    );
  }

  if (!results) {
    return (
      <div className="aa-card text-center text-sm text-[#4A5159]">
        Calculating team summaries, rankings, and awards...
      </div>
    );
  }

  const totalLotsCount = results.soldPlayers.length + results.unsoldPlayers.length;
  const focusedTeam =
    results.teams.find((t) => t.teamId === selectedTeamId) ?? results.teams[0] ?? null;

  return (
    <div className="space-y-6 text-[#14171A]">
      {/* Header matching Mockup Page 3 */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-[#14171A] pb-4">
        <div>
          <h1 className="font-display text-[52px] leading-none sm:text-[60px]">
            Final results
          </h1>
          <div className="aa-muted mt-1.5">
            Room {results.roomCode} &nbsp;|&nbsp; {results.auctionName} &nbsp;|&nbsp;{" "}
            {results.formatCode} &nbsp;|&nbsp; {totalLotsCount} lots
          </div>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="aa-btn-secondary"
          >
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="aa-btn-secondary"
          >
            {copied ? "Share link copied" : "Copy share link"}
          </button>
        </div>
      </header>

      {/* Awards Strip (4-up matching Mockup Page 3) */}
      {results.awards.length > 0 && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {results.awards.map((award) => (
            <div key={award.awardKey} className="aa-card">
              <div className="aa-muted">{award.title}</div>
              <h3 className="font-display my-1 text-[28px] leading-tight">
                {award.winnerName}
              </h3>
              <div className="aa-muted">
                {award.teamName} — {award.metricLabel}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Standings + Scoring Weights Split matching Mockup Page 3 */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="aa-card overflow-x-auto">
          <h3 className="font-display mb-2 text-[22px]">Standings</h3>
          <table className="aa-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Team</th>
                <th>Score</th>
                <th>Spent</th>
                <th>Purse left</th>
                <th>Roles</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {results.teams.map((team) => {
                const isSelected = focusedTeam?.teamId === team.teamId;
                return (
                  <tr
                    key={team.teamId}
                    style={isSelected ? { backgroundColor: "#F8F9FA" } : undefined}
                  >
                    <td className="font-semibold">{team.rank}</td>
                    <td className="font-semibold">
                      {team.name}
                      {team.isBot ? " (Bot)" : ""}
                    </td>
                    <td className="font-bold">{team.scoreBreakdown.totalScore}</td>
                    <td>{team.totalSpent}</td>
                    <td>{team.remainingPurse}</td>
                    <td>
                      {team.quotaCompliant ? (
                        <span style={{ color: "#1F6B3A", fontWeight: 600 }}>
                          Quota met
                        </span>
                      ) : (
                        <span
                          title={team.quotaViolations.join(" ")}
                          style={{ color: "#C8102E", fontWeight: 600 }}
                        >
                          {team.quotaViolations.length} issue(s)
                        </span>
                      )}
                    </td>
                    <td className="no-print text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedTeamId(team.teamId)}
                        className="aa-btn-secondary !h-[34px] !px-3 !text-sm"
                      >
                        Squad ({team.squadCount})
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <aside className="aa-card no-print">
          <h3 className="font-display mb-3 text-[22px]">Scoring weights</h3>

          <label className="block text-sm font-semibold text-[#14171A]">
            <span className="flex justify-between">
              <span>Batting runs</span>
              <span className="aa-muted">{weights.battingRunWeight.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={0.1}
              step={0.01}
              value={weights.battingRunWeight}
              onChange={(e) =>
                updateWeight("battingRunWeight", Number(e.target.value))
              }
              className="mt-1 w-full accent-[#C8102E]"
            />
          </label>

          <label className="mt-3 block text-sm font-semibold text-[#14171A]">
            <span className="flex justify-between">
              <span>Bowling wickets</span>
              <span className="aa-muted">{weights.bowlingWicketWeight.toFixed(1)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={weights.bowlingWicketWeight}
              onChange={(e) =>
                updateWeight("bowlingWicketWeight", Number(e.target.value))
              }
              className="mt-1 w-full accent-[#C8102E]"
            />
          </label>

          <label className="mt-3 block text-sm font-semibold text-[#14171A]">
            <span className="flex justify-between">
              <span>Quota bonus</span>
              <span className="aa-muted">{weights.quotaComplianceBonus}</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={weights.quotaComplianceBonus}
              onChange={(e) =>
                updateWeight("quotaComplianceBonus", Number(e.target.value))
              }
              className="mt-1 w-full accent-[#C8102E]"
            />
          </label>

          <label className="mt-3 block text-sm font-semibold text-[#14171A]">
            <span className="flex justify-between">
              <span>Role balance</span>
              <span className="aa-muted">{weights.balanceBonusPerRole}</span>
            </span>
            <input
              type="range"
              min={0}
              max={50}
              step={1}
              value={weights.balanceBonusPerRole}
              onChange={(e) =>
                updateWeight("balanceBonusPerRole", Number(e.target.value))
              }
              className="mt-1 w-full accent-[#C8102E]"
            />
          </label>

          <label className="mt-3 block text-sm font-semibold text-[#14171A]">
            <span className="flex justify-between">
              <span>Purse efficiency</span>
              <span className="aa-muted">{weights.purseEfficiencyWeight.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={0.2}
              step={0.01}
              value={weights.purseEfficiencyWeight}
              onChange={(e) =>
                updateWeight("purseEfficiencyWeight", Number(e.target.value))
              }
              className="mt-1 w-full accent-[#C8102E]"
            />
          </label>

          <p className="aa-muted mt-4 leading-[1.5]">
            {results.methodologyNote}
          </p>
        </aside>
      </section>

      {/* Team Squad Rosters */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {results.teams.map((team) => {
          const isHighlighted = focusedTeam?.teamId === team.teamId;
          return (
            <div
              key={team.teamId}
              className="aa-card"
              style={isHighlighted ? { borderColor: "#C8102E" } : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9CED3] pb-2.5">
                <h4 className="font-display text-[22px] leading-none">
                  #{team.rank} {team.name}
                  {team.isBot ? " (Bot)" : ""}
                </h4>
                <span className="aa-muted">
                  Spent {team.totalSpent} &nbsp;|&nbsp; Left {team.remainingPurse}
                </span>
              </div>

              {!team.quotaCompliant && (
                <ul className="mt-2.5 space-y-1 text-xs font-medium text-[#C8102E]">
                  {team.quotaViolations.map((v, idx) => (
                    <li key={idx}>• {v}</li>
                  ))}
                </ul>
              )}

              {team.squad.length === 0 ? (
                <p className="aa-muted mt-3">No players signed.</p>
              ) : (
                <table className="aa-table mt-1">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Role</th>
                      <th className="!text-right">Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {team.squad.map((p) => (
                      <tr key={p.auctionPlayerId}>
                        <td className="font-semibold">{p.playerName}</td>
                        <td>
                          <span className="aa-tag">{p.primaryRole}</span>
                        </td>
                        <td className="!text-right font-semibold">{p.finalPrice}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </section>

      {results.unsoldPlayers.length > 0 && (
        <section className="aa-card">
          <h3 className="font-display mb-3 text-[22px]">
            Unsold / skipped players ({results.unsoldPlayers.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {results.unsoldPlayers.map((u) => (
              <span key={u.auctionPlayerId} className="aa-tag">
                {u.playerName} ({u.primaryRole}) — {u.reason}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
