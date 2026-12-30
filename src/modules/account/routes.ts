import { Router } from "express";
import { z } from "zod";
import { currentUser, requireUser } from "../../access/guards.js";
import { businesses, users, type UserDoc } from "../../db/collections.js";

export const accountRoutes = Router();

accountRoutes.use(requireUser);

// Unknown keys are rejected, so role, status and email can never slip through
const profileInput = z
  .strictObject({
    name: z.string().trim().min(2, "Enter your full name.").max(60),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{7,18}$/, "Enter a valid phone number."),
    address: z.string().trim().max(160),
    image: z.union(
      [
        z.literal("").transform(() => null), // An empty box removes the photo
        z.url({ protocol: /^https$/ }).max(500),
      ],
      "Use an https image link.",
    ),
  })
  .partial();

const toProfile = (user: UserDoc) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  image: user.image ?? null,
  phone: user.phone ?? null,
  address: user.address ?? null,
  role: user.role,
  memberSince: user.createdAt,
});

accountRoutes.get("/", async (req, res) => {
  const user = currentUser(req);
  const business =
    user.role === "manager"
      ? await businesses.findOne(
          { managerId: user._id },
          { projection: { _id: 0, managerId: 0 } },
        )
      : null;

  res.json({ data: { ...toProfile(user), business } });
});

accountRoutes.patch("/", async (req, res) => {
  const changes = profileInput.parse(req.body);
  const user = await users.findOneAndUpdate(
    { _id: currentUser(req)._id },
    { $set: { ...changes, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  res.json({ data: toProfile(user!) });
});
