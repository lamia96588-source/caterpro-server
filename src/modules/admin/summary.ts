import { countIf, sumIf } from "../../db/aggregation.js";
import { bookings, packages, payments, users } from "../../db/collections.js";
import { ACTIVE, isAwaitingPayment } from "../bookings/queries.js";
import { joinBusiness } from "../packages/queries.js";

const TIME_ZONE = "Asia/Dhaka";
const MONTHS = 12;

/** "2027-01" for the last twelve months in Dhaka, oldest first. */
function recentMonths() {
  const today = new Date(Date.now() + 6 * 3_600_000);
  return Array.from({ length: MONTHS }, (_, index) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - MONTHS + 1 + index))
      .toISOString()
      .slice(0, 7),
  );
}

async function monthlyRevenue() {
  const months = recentMonths();
  const rows = await payments
    .aggregate<{ _id: string; revenue: number }>([
      { $match: { status: "paid", paidAt: { $gte: new Date(`${months[0]}-01T00:00:00+06:00`) } } },
      {
        $group: {
          _id: { $dateToString: { date: "$paidAt", format: "%Y-%m", timezone: TIME_ZONE } },
          revenue: { $sum: "$amount" },
        },
      },
    ])
    .toArray();
  const byMonth = new Map(rows.map(({ _id, revenue }) => [_id, revenue]));
  // Months without payments are part of the picture too
  return months.map((month) => ({ month, revenue: byMonth.get(month) ?? 0 }));
}

const popularPackages = () =>
  bookings
    .aggregate([
      { $match: { status: { $nin: ["rejected", "cancelled"] } } },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: "$packageId",
          name: { $last: "$package.name" },
          bookings: { $sum: 1 },
          guests: { $sum: "$guests" },
        },
      },
      { $sort: { bookings: -1, guests: -1, _id: 1 } },
      { $limit: 5 },
    ])
    .toArray();

const bookingsByManager = () =>
  bookings
    .aggregate([
      { $group: { _id: "$managerId", bookings: { $sum: 1 } } },
      { $sort: { bookings: -1, _id: 1 } },
      { $limit: 5 },
      { $set: { managerId: "$_id" } },
      ...joinBusiness,
      { $project: { bookings: 1, name: { $ifNull: ["$business.name", "No business name"] } } },
    ])
    .toArray();

export async function getPlatformSummary() {
  const [[people], packageCount, statuses, [counts], [money], months, popular, managers] =
    await Promise.all([
      users
        .aggregate([
          {
            $group: {
              _id: null,
              customers: countIf({ $eq: ["$role", "customer"] }),
              managers: countIf({ $eq: ["$role", "manager"] }),
            },
          },
          { $unset: "_id" },
        ])
        .toArray(),
      packages.countDocuments({ archivedAt: null }),
      bookings
        .aggregate([{ $group: { _id: "$status", bookings: { $sum: 1 } } }])
        .toArray(),
      bookings
        .aggregate([
          {
            $group: {
              _id: null,
              bookings: { $sum: 1 },
              active: countIf({ $in: ["$status", ACTIVE] }),
              completed: countIf({ $eq: ["$status", "completed"] }),
              awaitingPayment: countIf(isAwaitingPayment),
              awaitingAmount: sumIf(isAwaitingPayment, "$totalAmount"),
            },
          },
          { $unset: "_id" },
        ])
        .toArray(),
      payments
        .aggregate([
          { $match: { status: "paid" } },
          { $group: { _id: null, revenue: { $sum: "$amount" }, transactions: { $sum: 1 } } },
          { $unset: "_id" },
        ])
        .toArray(),
      monthlyRevenue(),
      popularPackages(),
      bookingsByManager(),
    ]);

  return {
    totals: {
      customers: 0,
      managers: 0,
      packages: packageCount,
      bookings: 0,
      active: 0,
      completed: 0,
      awaitingPayment: 0,
      awaitingAmount: 0,
      revenue: 0,
      transactions: 0,
      ...people,
      ...counts,
      ...money,
    },
    monthlyRevenue: months,
    bookingStatuses: statuses.map(({ _id, bookings }) => ({ status: _id, bookings })),
    popularPackages: popular,
    bookingsByManager: managers,
  };
}
