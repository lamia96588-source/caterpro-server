/**
 * Fills the database with demo accounts, categories and packages.
 * Safe to run again: it updates its own records and leaves everything else alone.
 */
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { ObjectId } from "mongodb";
import { closeDb, db } from "../db/client.js";
import {
  businesses,
  categories,
  createIndexes,
  packages,
  users,
  type Role,
} from "../db/collections.js";
import { seedCategories, seedManagers, seedPackages } from "./seed-data.js";

const password = process.env.SEED_PASSWORD ?? "";
if (password.length < 8) {
  throw new Error("Set SEED_PASSWORD (8+ characters) in .env first.");
}
const passwordHash = await hashPassword(password);
const now = new Date();

/** Writes the same records Better Auth creates on an email sign-up. */
async function upsertAccount(email: string, name: string, role: Role) {
  const user = await users.findOneAndUpdate(
    { email },
    {
      $set: { name, role, status: "active", updatedAt: now },
      $setOnInsert: { emailVerified: true, createdAt: now },
    },
    { upsert: true, returnDocument: "after" },
  );
  const userId = user!._id;

  await db.collection("account").updateOne(
    { userId, providerId: "credential" },
    {
      $set: { password: passwordHash, updatedAt: now },
      $setOnInsert: { accountId: userId.toHexString(), createdAt: now },
    },
    { upsert: true },
  );
  return userId;
}

try {
  await createIndexes();

  await upsertAccount("admin@caterpro.test", "CaterPro Admin", "admin");
  await upsertAccount("customer@caterpro.test", "Demo Customer", "customer");

  const managerIds: ObjectId[] = [];
  for (const manager of seedManagers) {
    const managerId = await upsertAccount(manager.email, manager.name, "manager");
    await businesses.updateOne(
      { managerId },
      { $set: manager.business },
      { upsert: true },
    );
    managerIds.push(managerId);
  }

  const categoryIds = new Map<string, ObjectId>();
  for (const [slug, name, description] of seedCategories) {
    const category = await categories.findOneAndUpdate(
      { slug },
      {
        $set: { name, description, image: `/images/categories/${slug}.webp` },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true, returnDocument: "after" },
    );
    categoryIds.set(slug, category!._id);
  }

  for (const [index, item] of seedPackages.entries()) {
    const managerId = managerIds[item.manager]!;
    await packages.updateOne(
      { managerId, name: item.name },
      {
        $set: {
          categoryId: categoryIds.get(item.category)!,
          summary: item.summary,
          description: item.description,
          images: [`/images/packages/${item.image}.webp`],
          pricePerPerson: item.price,
          minGuests: item.minGuests,
          menu: item.menu.map(([name, course, description]) => ({
            id: randomUUID(),
            name,
            course,
            description,
          })),
          extras: item.extras,
          isFeatured: item.featured,
          updatedAt: now,
        },
        $setOnInsert: {
          isAvailable: true,
          isHidden: false,
          archivedAt: null,
          createdAt: new Date(now.getTime() - index * 60_000),
        },
      },
      { upsert: true },
    );
  }

  console.log(
    `Seeded ${seedCategories.length} categories, ${seedPackages.length} packages and ${seedManagers.length + 2} accounts.`,
  );
} finally {
  await closeDb();
}
