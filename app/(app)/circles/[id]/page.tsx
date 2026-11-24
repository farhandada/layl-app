import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import CircleBoard from "@/components/circle-board";
import { currentAccount } from "@/lib/account";
import { getCircleBoard } from "@/lib/circles";
import { dateKeyIn, TIME_ZONE_COOKIE } from "@/lib/time-zone";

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
  const today = dateKeyIn((await cookies()).get(TIME_ZONE_COOKIE)?.value) ?? new Date().toISOString().slice(0, 10);
  const board = await getCircleBoard(accountId, id, today);
  if (!board) notFound();
  return <CircleBoard {...board} inviteOnArrival={invite === "1"} />;
}
