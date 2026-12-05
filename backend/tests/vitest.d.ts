import "vitest";

// Values shared from globalSetup.ts (project.provide) to test files (inject).
declare module "vitest" {
  export interface ProvidedContext {
    mongoUri: string;
  }
}
