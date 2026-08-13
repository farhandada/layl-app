/**
 * Loads the worker's environment, as a side effect of being imported.
 *
 * A module of its own because imports are hoisted: calling dotenv's `config()`
 * in the worker's own body runs it *after* every `import` in that file has
 * already been evaluated, so `@/lib/prisma` reads DATABASE_URL before anything
 * has set it and the worker dies on startup. Imported first, this runs first.
 */
import { config } from "dotenv";

config({ path: process.env.WORKER_ENV_FILE ?? ".env.worker" });
