import Link from "next/link";
import { AuctionResultsView } from "@/components/AuctionResultsView";
import { BrandLogo } from "@/components/BrandLogo";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4001";

export default async function ShareableResultsPage({
  params,
}: {
  params: Promise<{ auctionId: string }>;
}) {
  const { auctionId } = await params;

  return (
    <div className="min-h-screen bg-[#F4F6FB]">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="no-print mb-6 flex items-center justify-between">
          <BrandLogo variant="light" />
          <Link
            href="/"
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            ← Back to AuctionArena
          </Link>
        </div>
        <AuctionResultsView apiUrl={API_URL} auctionId={auctionId} />
      </main>
    </div>
  );
}
