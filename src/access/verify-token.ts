import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { env } from "../config/env.js";

export const TOKEN_AUDIENCE = "caterpro-api";

/**
 * Better Auth signs tokens with a private key that never leaves the client app.
 * The matching public keys are published at this URL, and jose caches them.
 */
const publicKeys = createRemoteJWKSet(
  new URL(`${env.CLIENT_URL}/api/auth/jwks`),
);

/** Returns the user id inside a valid token. Throws for anything else. */
export async function verifyToken(
  token: string,
  keys: JWTVerifyGetKey = publicKeys,
): Promise<string> {
  const { payload } = await jwtVerify(token, keys, {
    issuer: env.CLIENT_URL,
    audience: TOKEN_AUDIENCE,
    requiredClaims: ["sub", "exp"],
  });
  return payload.sub!;
}
