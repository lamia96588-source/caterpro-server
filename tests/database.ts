import { MongoMemoryServer } from "mongodb-memory-server";

/** A throwaway database, so tests never touch development data. */
export default async function setup() {
  const server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri();
  return () => server.stop();
}
