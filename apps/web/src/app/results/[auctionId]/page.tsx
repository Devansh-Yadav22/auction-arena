import Link from "next/link";
import { AuctionResultsView } from "@/components/AuctionResultsView";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4001";

export default async function ShareableResultsPage({
  params,
}: {
  params: Promise<{ auctionId: string }>;
}) {
  const { auctionId } = await params;

  return (
    <div className="min-h-screen bg-[#E9ECEF] text-[#14171A]">
      <main className="mx-auto max-w-[1280px] px-6 py-8 lg:px-12">
        <div className="no-print mb-6 flex items-center justify-between">
          <span className="font-display text-[26px] leading-none">Auction Arena</span>
          <Link href="/" className="aa-btn-secondary inline-flex items-center">
            Back to home
          </Link>
        </div>
        <AuctionResultsView apiUrl={API_URL} auctionId={auctionId} />
      </main>
    </div>
  );
}
