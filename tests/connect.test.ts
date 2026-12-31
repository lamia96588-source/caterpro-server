import { connect as openSocket, createServer, type AddressInfo } from "node:net";
import { MongoClient } from "mongodb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ensureConnected } from "../src/db/connect.js";

/** Stands between the driver and MongoDB, and drops every connection while `isDown`. */
let isDown = true;
const target = new URL(process.env.MONGODB_URI!.replace(/^mongodb:/, "http:"));
const proxy = createServer((socket) => {
  socket.on("error", () => {});
  if (isDown) return socket.destroy();
  const database = openSocket(Number(target.port), target.hostname);
  database.on("error", () => socket.destroy());
  socket.on("close", () => database.destroy());
  socket.pipe(database).pipe(socket);
});
let client: MongoClient;

beforeAll(async () => {
  await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
  const { port } = proxy.address() as AddressInfo;
  client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, { serverSelectionTimeoutMS: 300 });
});
afterAll(async () => {
  await client.close();
  proxy.close();
});

it("connects again after the first connection failed", async () => {
  const ping = () => client.db("caterpro_test").command({ ping: 1 });
  await expect(ping()).rejects.toThrow();
  isDown = false;
  // This is the fault in the driver: the network is back, but the client stays closed
  await expect(ping()).rejects.toThrow("Topology is closed");
  await ensureConnected(client);
  expect(await ping()).toMatchObject({ ok: 1 });
});
