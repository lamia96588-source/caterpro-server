import { app } from "./app.js";
import { env } from "./config/env.js";

// Vercel imports the app and handles requests itself
if (!process.env.VERCEL) {
  app.listen(env.PORT, () => {
    console.log(`CaterPro API on http://localhost:${env.PORT}`);
  });
}

export default app;
