/**
 * Adds a year of made-up bookings and payments, so the dashboards and charts of
 * a demo site have something to show. Run `npm run seed` first. Every record is
 * marked with DEMO in its code, and running this again adds nothing twice.
 */
import { ObjectId } from "mongodb";
import { closeDb } from "../db/client.js";
import {
  bookings,
  createIndexes,
  packages,
  payments,
  reviews,
  users,
  type BookingDoc,
  type BookingStatus,
  type PaymentStatus,
} from "../db/collections.js";
import { toEventTime } from "../modules/bookings/event-time.js";

const DAY_MS = 86_400_000;
const now = Date.now();

const customerNames = ["Tasnim Ahmed", "Rafiq Hossain", "Mitu Chowdhury", "Sabbir Khan"];

/** Days from today, package number, customer number, extra guests, status, payment. */
type Row = [number, number, number, number, BookingStatus, PaymentStatus?];
const rows: Row[] = [
  [-338, 0, 0, 50, "completed", "paid"],
  [-315, 2, 1, 15, "completed", "paid"],
  [-290, 4, 2, 20, "completed", "paid"],
  [-262, 0, 3, 100, "completed", "paid"],
  [-248, 3, 1, 30, "completed", "paid"],
  [-221, 6, 0, 10, "completed", "paid"],
  [-196, 7, 2, 40, "completed", "paid"],
  [-181, 1, 3, 60, "completed", "paid"],
  [-160, 2, 1, 35, "completed", "paid"],
  [-139, 5, 2, 15, "completed", "refunded"],
  [-128, 0, 0, 150, "completed", "paid"],
  [-97, 8, 3, 25, "completed", "paid"],
  [-84, 4, 0, 30, "completed", "paid"],
  [-61, 1, 2, 80, "completed", "paid"],
  [-52, 2, 1, 40, "completed", "paid"],
  [-33, 0, 3, 120, "completed", "paid"],
  [-24, 6, 0, 20, "completed", "paid"],
  [-9, 3, 1, 25, "completed", "failed"],
  [-4, 7, 2, 30, "completed"],
  [-70, 9, 3, 10, "cancelled"],
  [-45, 5, 0, 5, "rejected"],
  [1, 2, 1, 20, "preparing"],
  [12, 0, 3, 90, "confirmed"],
  [26, 6, 2, 15, "confirmed"],
  [40, 1, 0, 50, "pending"],
  [55, 4, 1, 25, "pending"],
];

const steps: BookingStatus[] = ["pending", "confirmed", "preparing", "in_progress", "completed"];

try {
  await createIndexes();

  const customerIds: ObjectId[] = [];
  for (const [index, name] of customerNames.entries()) {
    const customer = await users.findOneAndUpdate(
      { email: `demo.customer${index + 1}@caterpro.test` },
      {
        $setOnInsert: {
          name,
          role: "customer",
          status: "active",
          emailVerified: true,
          createdAt: new Date(now - 360 * DAY_MS),
          updatedAt: new Date(now),
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    customerIds.push(customer!._id);
  }

  const menu = await packages.find({ archivedAt: null }).sort({ createdAt: -1, _id: 1 }).toArray();
  if (menu.length === 0) throw new Error("There are no packages yet. Run `npm run seed` first.");

  let added = 0;
  for (const [index, [day, packageNumber, customer, extraGuests, status, payment]] of rows.entries()) {
    const number = String(index + 1).padStart(3, "0");
    const item = menu[packageNumber % menu.length]!;
    const date = new Date(now + day * DAY_MS).toISOString().slice(0, 10);
    const eventAt = toEventTime(date, "19:00")!;
    const createdAt = new Date(Math.min(eventAt.getTime() - 25 * DAY_MS, now - DAY_MS));
    const guests = item.minGuests + extraGuests;

    const reached = steps.includes(status)
      ? steps.slice(0, steps.indexOf(status) + 1)
      : (["pending", status] as BookingStatus[]);
    const lastChange = status === "completed" ? eventAt.getTime() + 4 * 3_600_000 : now - DAY_MS / 2;
    const end = Math.max(createdAt.getTime(), Math.min(lastChange, now));
    const history = reached.map((step, position) => ({
      status: step,
      at: new Date(
        createdAt.getTime() +
          ((end - createdAt.getTime()) * position) / Math.max(1, reached.length - 1),
      ),
    }));

    const booking: Omit<BookingDoc, "_id"> = {
      code: `CP-DEMO${number}`,
      customerId: customerIds[customer]!,
      managerId: item.managerId,
      packageId: item._id,
      package: {
        name: item.name,
        image: item.images[0] ?? "",
        pricePerPerson: item.pricePerPerson,
        menu: item.menu,
      },
      eventType: "Other",
      eventAt,
      location: "Demo venue, Dhaka",
      phone: "+880 1700-000000",
      guests,
      instructions: "",
      totalAmount: guests * item.pricePerPerson,
      status,
      paymentStatus: payment ?? "pending",
      history,
      ...(status === "rejected" && { rejectionReason: "We are fully booked on this day." }),
      createdAt,
      updatedAt: new Date(end),
    };
    const { upsertedId } = await bookings.updateOne(
      { code: booking.code },
      { $setOnInsert: booking },
      { upsert: true },
    );
    if (!upsertedId) continue;
    added += 1;

    if (payment) {
      const paidAt = new Date(Math.min(end + DAY_MS, now));
      await payments.insertOne({
        _id: new ObjectId(),
        transactionId: `DEMO-${number}`,
        bookingId: upsertedId,
        bookingCode: booking.code,
        packageName: item.name,
        customerId: booking.customerId,
        managerId: booking.managerId,
        amount: booking.totalAmount,
        method: "Demo card",
        status: payment,
        createdAt: paidAt,
        paidAt: payment === "failed" ? null : paidAt,
      });
    }
  }

  // Marked as demo in the text itself, so nobody takes them for real customers
  const comments: [stars: number, comment: string][] = [
    [5, "Demo review: the food was hot when it reached the table, and there was enough for everyone."],
    [4, "Demo review: polite servers and tasty food. The dessert came a little late."],
    [5, "Demo review: the price was exactly what the booking said. Easy to pay afterwards."],
    [3, "Demo review: good food, but the setup took longer than planned."],
  ];
  const paid = await bookings
    .find({ code: /^CP-DEMO/, status: "completed", paymentStatus: "paid" })
    .sort({ eventAt: -1 })
    .limit(8)
    .toArray();
  for (const [index, booking] of paid.entries()) {
    const [rating, comment] = comments[index % comments.length]!;
    await reviews.updateOne(
      { bookingId: booking._id },
      {
        $setOnInsert: {
          packageId: booking.packageId,
          managerId: booking.managerId,
          customerId: booking.customerId,
          rating,
          comment,
          createdAt: new Date(Math.min(booking.eventAt.getTime() + 2 * DAY_MS, now)),
        },
      },
      { upsert: true },
    );
  }
  console.log(`Added ${added} demo bookings.`);
} finally {
  await closeDb();
}
