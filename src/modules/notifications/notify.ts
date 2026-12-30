import { ObjectId } from "mongodb";
import { notifications, type NotificationDoc } from "../../db/collections.js";

type News = Pick<NotificationDoc, "userId" | "bookingId" | "title" | "text"> & { event: string };

/** The change itself is already saved, so a failure here is logged and not thrown. */
export async function notify({ event, ...news }: News) {
  const key = `${event}:${news.bookingId}:${news.userId}`;
  try {
    await notifications.updateOne(
      { key },
      { $setOnInsert: { _id: new ObjectId(), ...news, readAt: null, createdAt: new Date() } },
      { upsert: true },
    );
  } catch (error) {
    console.error("Notification was not saved", error);
  }
}
