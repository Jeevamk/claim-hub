import { AsyncLocalStorage } from "node:async_hooks";
import type { Role } from "../modules/auth/permissions";

/**
 * Who is acting, and inside which organization. Set once per request by the
 * authenticate middleware and read by the tenant plugin on every query, so
 * isolation never depends on a developer remembering to add a filter.
 */
export interface RequestContext {
  userId?: string;
  role?: Role;
  /** The organization in scope. null = no organization selected. */
  organizationId: string | null;
  /** Trusted internal code (login, seeder, auth lookups). May run unscoped. */
  isSystem: boolean;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const getContext = (): RequestContext | undefined => storage.getStore();

/** Synchronous entry point used by the authenticate middleware around next(). */
export const runWithContext = <T>(context: RequestContext, fn: () => T): T => storage.run(context, fn);

/**
 * Runs fn in the given context and awaits its result INSIDE that context.
 *
 * Mongoose queries are lazy thenables: `() => Model.find()` only builds the
 * query, and it executes when awaited. Without the inner await the query
 * would run after leaving the context and the tenant plugin would see none.
 */
export const runInContext = <T>(context: RequestContext, fn: () => T | PromiseLike<T>): Promise<T> =>
  storage.run(context, async () => await fn());

/** Unscoped access across all organizations. Only for trusted internal code. */
export const runAsSystem = <T>(fn: () => T | PromiseLike<T>): Promise<T> =>
  runInContext({ organizationId: null, isSystem: true }, fn);

/** Internal code acting inside one organization (seeder, onboarding, tests). */
export const runInOrganization = <T>(organizationId: string, fn: () => T | PromiseLike<T>): Promise<T> =>
  runInContext({ organizationId, isSystem: true }, fn);
