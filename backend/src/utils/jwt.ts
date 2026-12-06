import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";
import { AppError } from "./AppError";

interface AccessTokenPayload {
  sub: string;
  /** Issued at, in seconds */
  iat: number;
}

/**
 * The token only identifies the user. Role, organization and active status
 * are re-read from the database on every request, so deactivating a user or
 * changing their role takes effect immediately rather than when the token expires.
 */
export const signAccessToken = (userId: string): string =>
  jwt.sign({}, env.JWT_SECRET, {
    subject: userId,
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  });

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  try {
    // Pin the algorithm: never let the token header choose it
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof payload === "string" || !payload.sub || typeof payload.iat !== "number") {
      throw new AppError(401, "INVALID_TOKEN", "Invalid access token");
    }
    return { sub: payload.sub, iat: payload.iat };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError(401, "TOKEN_EXPIRED", "Access token has expired");
    }
    throw new AppError(401, "INVALID_TOKEN", "Invalid access token");
  }
};
