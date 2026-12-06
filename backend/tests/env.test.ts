import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env";

const valid = {
  MONGODB_URI: "mongodb://localhost:27017/claimhub",
  JWT_SECRET: "x".repeat(32),
};

describe("parseEnv", () => {
  it("applies defaults for optional values", () => {
    const env = parseEnv(valid);

    expect(env).toMatchObject({
      NODE_ENV: "development",
      PORT: 5000,
      JWT_EXPIRES_IN: "1d",
      CLIENT_URL: "http://localhost:5173",
    });
  });

  it("trusts no proxy unless told how many sit in front of the API", () => {
    expect(parseEnv(valid).TRUST_PROXY).toBe(0);
    expect(parseEnv({ ...valid, TRUST_PROXY: "1" }).TRUST_PROXY).toBe(1);
    expect(() => parseEnv({ ...valid, TRUST_PROXY: "-1" })).toThrowError(/TRUST_PROXY/);
  });

  it("reads extra CORS origins from a comma-separated list", () => {
    expect(parseEnv(valid).CORS_ORIGINS).toEqual([]);
    expect(parseEnv({ ...valid, CORS_ORIGINS: " https://claimhub.vercel.app/, https://claims.example.com " }).CORS_ORIGINS).toEqual([
      "https://claimhub.vercel.app",
      "https://claims.example.com",
    ]);
    expect(() => parseEnv({ ...valid, CORS_ORIGINS: "not a url" })).toThrowError(/CORS_ORIGINS/);
  });

  it("treats empty variables as not set", () => {
    const env = parseEnv({ ...valid, SMTP_HOST: "", SMTP_PORT: "", MAIL_FROM: "", CORS_ORIGINS: "" });
    expect(env.SMTP_HOST).toBeUndefined();
    expect(env).toMatchObject({ SMTP_PORT: 587, CORS_ORIGINS: [] });
    expect(env.MAIL_FROM).toContain("no-reply");
  });

  it("coerces PORT to a number", () => {
    expect(parseEnv({ ...valid, PORT: "8080" }).PORT).toBe(8080);
  });

  it("lists every problem at once", () => {
    const run = () => parseEnv({ JWT_SECRET: "short", NODE_ENV: "staging" });

    expect(run).toThrowError(/MONGODB_URI/);
    expect(run).toThrowError(/JWT_SECRET must be at least 32 characters/);
    expect(run).toThrowError(/NODE_ENV/);
  });
});
