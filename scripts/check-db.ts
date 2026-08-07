import "dotenv/config";
import { prisma } from "../lib/prisma";

async function main() {
  const counts = {
    reciters: await prisma.reciter.count(),
    tracks: await prisma.track.count(),
    playlists: await prisma.playlist.count(),
    favorites: await prisma.favorite.count(),
  };
  console.log("DB OK:", counts);
}

main()
  .catch((e) => {
    console.error("DB FAILED:", e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
