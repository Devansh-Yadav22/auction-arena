import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AuctionArena — Private Cricket Player Auctions",
  description:
    "Create rooms, invite friends, curate all-time or modern player pools, and build dream cricket teams in real time.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
