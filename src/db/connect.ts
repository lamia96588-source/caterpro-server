import type { MongoClient } from "mongodb";

/**
 * Opens the connection, or opens it again after a failed start. The driver keeps a client
 * closed for good when its first connection fails, and Vercel can cut that one off by
 * pausing the function. Costs nothing while the client is connected.
 */
export async function ensureConnected(client: MongoClient) {
  try {
    await client.connect();
  } catch {
    // The failed attempt may have started before the pause, so one fresh try is fair
    await client.connect();
  }
}
