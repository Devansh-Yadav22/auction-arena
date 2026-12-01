import { spawn } from "node:child_process";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import type {
  CatalogueStatsSummary,
  CatalogueSyncRequest,
} from "@auction-arena/shared";

export interface CatalogueSyncResult {
  startedAtUtc: string;
  finishedAtUtc: string;
  output: string;
  stats: CatalogueStatsSummary;
}

export class CatalogueSyncService {
  private syncInProgress = false;
  private readonly repoRoot: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly databaseUrl: string
  ) {
    // Resolve monorepo root from apps/server or repo root cleanly.
    this.repoRoot = path.resolve(process.cwd()).endsWith(`${path.sep}server`)
      ? path.resolve(process.cwd(), "..", "..")
      : path.resolve(process.cwd());
  }

  async getStats(): Promise<CatalogueStatsSummary> {
    const [totalPlayers, activePlayers, retiredLegends, formatRows] =
      await Promise.all([
        this.prisma.player.count(),
        this.prisma.player.count({
          where: { internationalStatus: { in: ["ACTIVE", "PARTIAL_RETIRED"] } },
        }),
        this.prisma.player.count({ where: { internationalStatus: "RETIRED" } }),
        this.prisma.format.findMany({
          include: { _count: { select: { stats: true } } },
        }),
      ]);

    const byFormat: Record<string, number> = {};
    for (const row of formatRows) {
      byFormat[row.code] = row._count.stats;
    }

    return {
      totalPlayers,
      activePlayers,
      retiredLegends,
      byFormat,
      syncInProgress: this.syncInProgress,
    };
  }

  async runSync(req: CatalogueSyncRequest): Promise<CatalogueSyncResult> {
    if (this.syncInProgress) {
      throw new Error("A catalogue sync is already running.");
    }
    if (!req.includeCricsheet && !req.includeWikipediaLegends) {
      throw new Error("Select at least one data source (Cricsheet or Wikipedia Legends).");
    }

    this.syncInProgress = true;
    const startedAtUtc = new Date().toISOString();

    const args = [
      "-m",
      "auction_pipeline.jobs.sync_catalogue",
      "--max-matches-per-format",
      String(req.maxMatchesPerFormat),
      "--workdir",
      path.join(this.repoRoot, "data-pipeline", "raw"),
      "--dsn",
      this.databaseUrl,
    ];
    if (!req.includeCricsheet) args.push("--skip-cricsheet");
    if (!req.includeWikipediaLegends) args.push("--skip-wikipedia");

    const pythonPath = path.join(this.repoRoot, "data-pipeline", "src");

    try {
      const output = await new Promise<string>((resolve, reject) => {
        const child = spawn("python", args, {
          cwd: this.repoRoot,
          env: { ...process.env, PYTHONPATH: pythonPath },
        });

        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk: Buffer) => {
          stdout += chunk.toString();
        });
        child.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        child.on("error", (err) => reject(err));
        child.on("close", (code) => {
          if (code !== 0) {
            reject(
              new Error(
                `Catalogue sync exited with code ${code}: ${stderr.trim() || stdout.trim()}`
              )
            );
            return;
          }
          resolve(stdout.trim());
        });
      });

      const stats = await this.getStats();
      return {
        startedAtUtc,
        finishedAtUtc: new Date().toISOString(),
        output,
        stats,
      };
    } finally {
      this.syncInProgress = false;
    }
  }
}
