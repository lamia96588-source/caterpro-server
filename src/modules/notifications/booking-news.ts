import type { BookingDoc, BookingStatus, PaymentDoc } from "../../db/collections.js";
import { notify } from "./notify.js";

const money = (amount: number) => `BDT ${amount.toLocaleString("en-US")}`;
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" });

type News = [title: string, text: string];

function customerNews(booking: BookingDoc): News | null {
  const { code, totalAmount, rejectionReason, cancellationReason } = booking;
  const event = `${booking.package.name} on ${day.format(booking.eventAt)}`;

  const news: Partial<Record<BookingStatus, News>> = {
    confirmed: [
      "Your booking is confirmed",
      `${event}. The total is ${money(totalAmount)}, to pay after the event.`,
    ],
    preparing: ["Your caterer has started preparing", event],
    in_progress: ["Your event is being served", event],
    completed: [
      "Your event is complete",
      `You can now pay ${money(totalAmount)} for booking ${code}.`,
    ],
    rejected: ["Your booking request was rejected", `${event}. Reason: ${rejectionReason}`],
    // Without a reason the customer cancelled it themself
    ...(cancellationReason && {
      cancelled: ["Your booking was cancelled by CaterPro", `${event}. Reason: ${cancellationReason}`],
    }),
  };
  return news[booking.status] ?? null;
}

function managerNews(booking: BookingDoc): News | null {
  const { guests, cancellationReason } = booking;
  const event = `${booking.package.name} on ${day.format(booking.eventAt)}`;

  if (booking.status === "pending") return ["New booking request", `${event}, ${guests} guests.`];
  if (booking.status !== "cancelled") return null;
  return cancellationReason
    ? ["A booking was cancelled by CaterPro", `${event}. Reason: ${cancellationReason}`]
    : ["A customer cancelled a request", event];
}

/** Tells the people of a booking about the status it has just reached. */
export async function notifyStatus(booking: BookingDoc) {
  const { _id: bookingId, customerId, managerId, status: event } = booking;
  const forCustomer = customerNews(booking);
  const forManager = managerNews(booking);

  await Promise.all([
    forCustomer &&
      notify({ event, bookingId, userId: customerId, title: forCustomer[0], text: forCustomer[1] }),
    forManager &&
      notify({ event, bookingId, userId: managerId, title: forManager[0], text: forManager[1] }),
  ]);
}

export async function notifyPayment(payment: PaymentDoc, event: "paid" | "refunded") {
  const { bookingId, customerId, managerId, bookingCode } = payment;
  const amount = money(payment.amount);
  const [title, text] =
    event === "paid"
      ? ["Payment received", `${amount} was paid for booking ${bookingCode}.`]
      : ["Payment refunded", `${amount} was refunded for booking ${bookingCode}.`];

  await Promise.all(
    [customerId, managerId].map((userId) => notify({ event, bookingId, userId, title, text })),
  );
}
