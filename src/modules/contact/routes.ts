import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { CONTACT_TOPICS, contactMessages } from "../../db/collections.js";

export const contactRoutes = Router();

const contactInput = z.strictObject({
  name: z.string().trim().min(2, "Enter your full name.").max(60),
  email: z.email("Enter a valid email address.").max(120),
  topic: z.enum(CONTACT_TOPICS, "Choose a topic."),
  message: z
    .string()
    .trim()
    .min(20, "Write at least 20 characters so we can help.")
    .max(1500, "Keep the message under 1500 characters."),
});

contactRoutes.post("/", async (req, res) => {
  const input = contactInput.parse(req.body);
  await contactMessages.insertOne({
    _id: new ObjectId(),
    ...input,
    isHandled: false,
    createdAt: new Date(),
  });
  res.status(201).json({ data: { received: true } });
});
