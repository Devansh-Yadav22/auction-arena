import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Auction Arena — Private Cricket Player Auctions",
  description:
    "Open a room, send friends the code, build a pool of real international and franchise players, and bid live.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#E9ECEF] text-[#14171A] antialiased">
        {children}
      </body>
    </html>
  );
}
