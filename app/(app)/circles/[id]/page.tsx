import { notFound } from "next/navigation";
import CircleBoard from "@/components/circle-board";
import { currentAccount } from "@/lib/account";
import { getCircleBoard } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";

export const dynamic = "force-dynamic";
export const metadata = { title: "Circle · Layl" };

/** A circle's board, for its members only; anyone else finds nothing here. */
export default async function CirclePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ invite?: string }>;
}) {
  const [{ id }, { invite }] = await Promise.all([params, searchParams]);
  const { accountId } = await currentAccount();
  const board = await getCircleBoard(accountId, id, circleToday());
  if (!board) notFound();
  return <CircleBoard {...board} inviteOnArrival={invite === "1"} />;
}
