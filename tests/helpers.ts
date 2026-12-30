import { createServer, type Server } from "node:http";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { ObjectId } from "mongodb";
import { closeDb, db } from "../src/db/client.js";
import {
  categories,
  createIndexes,
  users,
  type BookingDoc,
  type PackageDoc,
  type Role,
} from "../src/db/collections.js";

const CLIENT_URL = "http://localhost:43110";
let keyServer: Server;
let privateKey: CryptoKey;
export const ids = {} as Record<Role, ObjectId>;
export const categoryId = new ObjectId();
export const now = new Date();

export const makePackage = (changes: Partial<PackageDoc> = {}): PackageDoc => ({
  _id: new ObjectId(),
  managerId: ids.manager,
  categoryId,
  name: "Test Feast",
  summary: "Short text",
  description: "Long text",
  images: ["/images/a.webp"],
  pricePerPerson: 500,
  minGuests: 20,
  menu: [{ id: "1", name: "Polao", description: "Rice", course: "Main Course" }],
  extras: [],
  isFeatured: false,
  isAvailable: true,
  isHidden: false,
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
  ...changes,
});

export const makeBooking = (changes: Partial<BookingDoc> = {}): BookingDoc => {
  const _id = new ObjectId();
  return {
    _id, code: `CP-${_id}`, customerId: ids.customer, managerId: ids.manager, packageId: new ObjectId(),
    package: { name: "Feast", image: "/images/a.webp", pricePerPerson: 500, menu: [] },
    eventType: "Wedding", eventAt: new Date(Date.now() + 5 * 86_400_000), location: "Dhanmondi, Dhaka",
    phone: "01700000000", guests: 100, instructions: "", totalAmount: 50_000, status: "pending",
    paymentStatus: "pending", history: [{ status: "pending", at: now }], createdAt: now, updatedAt: now,
    ...changes,
  };
};

export async function tokenFor(
  id: ObjectId,
  { issuer = CLIENT_URL, audience = "caterpro-api", expires = "5m", key = privateKey } = {},
) {
  const token = await new SignJWT({ role: "admin" }) // a role claim must be ignored
    .setProtectedHeader({ alg: "EdDSA", kid: "test" })
    .setSubject(id.toHexString())
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);
  return `Bearer ${token}`;
}

/** Starts a key server like the one Better Auth runs, and adds one user per role. */
export async function startTestData() {
  const pair = await generateKeyPair("EdDSA");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "test", alg: "EdDSA" };
  keyServer = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((done) => keyServer.listen(43110, done));

  await createIndexes();
  for (const role of ["customer", "manager", "admin"] as const) {
    ids[role] = new ObjectId();
    await users.insertOne({
      _id: ids[role],
      name: `Test ${role}`,
      email: `${role}@example.test`,
      role,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  }
  await categories.insertOne({
    _id: categoryId,
    name: "Wedding",
    slug: "wedding",
    description: "Wedding food",
    image: "/images/w.webp",
    createdAt: now,
  });
}

export async function clearTestData() {
  await db.dropDatabase();
  await closeDb();
  keyServer.close();
}
