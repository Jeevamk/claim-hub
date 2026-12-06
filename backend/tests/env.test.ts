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
