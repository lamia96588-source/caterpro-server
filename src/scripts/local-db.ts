/**
 * Runs MongoDB on this computer for development, so no Atlas account is needed.
 * Data is kept in .local-db between runs.
 */
import { mkdirSync } from "node:fs";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const dbPath = ".local-db";
mkdirSync(dbPath, { recursive: true });

const server = await MongoMemoryReplSet.create({
  replSet: { name: "caterpro", count: 1, storageEngine: "wiredTiger" },
  instanceOpts: [{ port: 27117, dbPath, storageEngine: "wiredTiger" }],
});

console.log(`Local MongoDB is ready: ${server.getUri()}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await server.stop({ doCleanup: false });
    process.exit(0);
  });
}
