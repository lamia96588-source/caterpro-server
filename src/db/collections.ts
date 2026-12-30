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
  /** Set while the manager's account is deactivated. */
  isSuspended?: boolean;
  /** Set instead of deleting, so old bookings keep their package. */
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const EVENT_TYPES = [
  "Wedding",
  "Corporate event",
  "Birthday party",
  "Outdoor event",
  "Family gathering",
  "Other",
] as const;

export const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "in_progress",
  "completed",
  "rejected",
  "cancelled",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface BookingDoc {
  _id: ObjectId;
  /** Short reference people can read out on the phone. */
  code: string;
  customerId: ObjectId;
  managerId: ObjectId;
  packageId: ObjectId;
  /** A copy from the day of booking. Later edits to the package do not change it. */
  package: Pick<PackageDoc, "name" | "pricePerPerson" | "menu"> & { image: string };
  eventType: (typeof EVENT_TYPES)[number];
  eventAt: Date;
  location: string;
  phone: string;
  guests: number;
  instructions: string;
  totalAmount: number;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  history: { status: BookingStatus; at: Date }[];
  rejectionReason?: string;
  /** Set when the admin cancels the booking. */
  cancellationReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentDoc {
  _id: ObjectId;
  /** Our own reference, shown to people. */
  transactionId: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  bookingId: ObjectId;
  bookingCode: string;
  packageName: string;
  customerId: ObjectId;
  managerId: ObjectId;
  amount: number;
  method: string | null;
  status: PaymentStatus;
  createdAt: Date;
  paidAt: Date | null;
}

/** One per completed booking. */
export interface ReviewDoc {
  _id: ObjectId;
  bookingId: ObjectId;
  packageId: ObjectId;
  managerId: ObjectId;
  customerId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
}

export interface NotificationDoc {
  _id: ObjectId;
  /** The event and the person, so a repeated event is saved once. */
  key: string;
  userId: ObjectId;
  bookingId: ObjectId;
  title: string;
  text: string;
  readAt: Date | null;
  createdAt: Date;
}

export interface RateLimitDoc {
  _id: string;
  count: number;
  expiresAt: Date;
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
export const bookings = db.collection<BookingDoc>("bookings");
export const payments = db.collection<PaymentDoc>("payments");
export const reviews = db.collection<ReviewDoc>("reviews");
export const notifications = db.collection<NotificationDoc>("notifications");
export const rateLimits = db.collection<RateLimitDoc>("rateLimits");
export const contactMessages =
  db.collection<ContactMessageDoc>("contactMessages");

export async function createIndexes() {
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    users.createIndex({ role: 1, createdAt: -1 }),
    businesses.createIndex({ managerId: 1 }, { unique: true }),
    categories.createIndex({ slug: 1 }, { unique: true }),
    packages.createIndex({ managerId: 1 }),
    packages.createIndex({ categoryId: 1, pricePerPerson: 1 }),
    bookings.createIndex({ code: 1 }, { unique: true }),
    bookings.createIndex({ customerId: 1, createdAt: -1 }),
    bookings.createIndex({ managerId: 1, status: 1, eventAt: 1 }),
    bookings.createIndex({ status: 1, createdAt: -1 }),
    payments.createIndex({ status: 1, paidAt: -1 }),
    payments.createIndex({ transactionId: 1 }, { unique: true }),
    payments.createIndex({ customerId: 1, createdAt: -1 }),
    payments.createIndex({ managerId: 1, createdAt: -1 }),
    // The database itself refuses a second open or paid payment for one booking
    payments.createIndex(
      { bookingId: 1, status: 1 },
      { unique: true, partialFilterExpression: { status: { $in: ["pending", "paid"] } } },
    ),
    payments.createIndex({ stripeSessionId: 1 }, { sparse: true }),
    payments.createIndex({ stripePaymentIntentId: 1 }, { sparse: true }),
    reviews.createIndex({ bookingId: 1 }, { unique: true }),
    reviews.createIndex({ packageId: 1, createdAt: -1 }),
    reviews.createIndex({ rating: -1, createdAt: -1 }),
    notifications.createIndex({ key: 1 }, { unique: true }),
    notifications.createIndex({ userId: 1, createdAt: -1 }),
    rateLimits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    contactMessages.createIndex({ isHandled: 1, createdAt: -1 }),
    packages.createIndex({ isFeatured: 1, createdAt: -1 }),
  ]);
}
