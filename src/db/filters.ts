const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Plain text search. What people type is never read as a pattern. */
export const containsText = (text: string) => ({ $regex: escapeRegex(text), $options: "i" });
