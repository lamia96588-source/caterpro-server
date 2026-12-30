import type { ObjectId } from "mongodb";
import { db } from "./client.js";

export const ROLES = ["customer", "manager", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const COURSES = [
  "Appetizer",
  "Main Course",
  "Side Dish",
  "Dessert",
  "Beverage",
] as const;
export type Course = (typeof COURSES)[number];

/** Created and owned by Better Auth on the client. Read here for role checks. */
export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  role: Role;
  status: "active" | "inactive";
  phone?: string | null;
  address?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BusinessDoc {
  _id: ObjectId;
  managerId: ObjectId;
  name: string;
  description: string;
  phone: string;
  address: string;
  image: string;
}

export interface CategoryDoc {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  image: string;
  createdAt: Date;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  course: Course;
  image?: string;
}

export interface PackageDoc {
  _id: ObjectId;
  managerId: ObjectId;
  categoryId: ObjectId;
  name: string;
  summary: string;
  description: string;
  images: string[];
  pricePerPerson: number;
  minGuests: number;
  menu: MenuItem[];
  extras: string[];
  isFeatured: boolean;
  /** Set by the manager: can it be booked right now? */
  isAvailable: boolean;
  /** Set by the admin: hides a misleading package from the public. */
  isHidden: boolean;
  /** Set instead of deleting, so old bookings keep their package. */
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const CONTACT_TOPICS = ["booking", "partner", "payment", "other"] as const;

export interface ContactMessageDoc {
  _id: ObjectId;
  name: string;
  email: string;
  topic: (typeof CONTACT_TOPICS)[number];
  message: string;
  isHandled: boolean;
  createdAt: Date;
}

export const users = db.collection<UserDoc>("user");
export const businesses = db.collection<BusinessDoc>("businesses");
export const categories = db.collection<CategoryDoc>("categories");
export const packages = db.collection<PackageDoc>("packages");
export const contactMessages =
  db.collection<ContactMessageDoc>("contactMessages");

export async function createIndexes() {
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    businesses.createIndex({ managerId: 1 }, { unique: true }),
    categories.createIndex({ slug: 1 }, { unique: true }),
    packages.createIndex({ managerId: 1 }),
    packages.createIndex({ categoryId: 1, pricePerPerson: 1 }),
    contactMessages.createIndex({ isHandled: 1, createdAt: -1 }),
    packages.createIndex({ isFeatured: 1, createdAt: -1 }),
  ]);
}
