import { MongoClient, type Db } from "mongodb";
import { env } from "../config/env.js";
import { ensureConnected } from "./connect.js";

const client = new MongoClient(env.MONGODB_URI, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 8000,
});

// The driver connects on the first query, so serverless cold starts stay cheap
export const db: Db = client.db(env.DB_NAME);

export const connectDb = () => ensureConnected(client);

export const closeDb = () => client.close();
