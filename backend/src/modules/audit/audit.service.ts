import type { ClientSession, QueryFilter, Types } from "mongoose";
import { pageMeta } from "../../utils/pagination";
import { AuditLog, type AuditLogDoc } from "./audit.model";

export interface AuditActor {
  userId: string | null;
  role: string;
}

export interface AuditEntry {
  entityType: string;
  entityId: Types.ObjectId | string;
  action: string;
  actor: AuditActor;
  changes?: Array<{ field: string; from: unknown; to: unknown }>;
  details?: Record<string, unknown>;
  internal?: boolean;
}

export const SYSTEM_ACTOR: AuditActor = { userId: null, role: "system" };

const MAX_VALUE_LENGTH = 500;

/** Keeps audit entries small: long values are stored truncated. */
const compact = (value: unknown): unknown => {
  if (value === undefined) return null;
  const json = JSON.stringify(value);
  return json && json.length > MAX_VALUE_LENGTH ? `${json.slice(0, MAX_VALUE_LENGTH)}…` : value;
};

/** Field-level diff of two answer sets (top-level keys; groups compare as a whole). */
export const diffAnswers = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
    .map((field) => ({ field, from: compact(before[field]), to: compact(after[field]) }));

export const recordAudit = async (entries: AuditEntry[], session?: ClientSession) => {
  if (!entries.length) return;
  await AuditLog.create(
    entries.map((entry) => ({
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      actorId: entry.actor.userId,
      actorRole: entry.actor.role,
      changes: entry.changes ?? [],
      details: entry.details,
      internal: entry.internal ?? false,
      at: new Date(),
    })),
    { session, ordered: true },
  );
};

export interface AuditQuery {
  page: number;
  limit: number;
  entityType?: string;
  entityId?: string;
  action?: string;
  actorId?: string;
  from?: Date;
  to?: Date;
}

export const listAuditLogs = async (query: AuditQuery) => {
  const filter: QueryFilter<AuditLogDoc> = {};
  if (query.entityType) filter.entityType = query.entityType;
  if (query.entityId) filter.entityId = query.entityId;
  if (query.action) filter.action = query.action;
  if (query.actorId) filter.actorId = query.actorId;
  if (query.from || query.to) filter.at = { ...(query.from && { $gte: query.from }), ...(query.to && { $lte: query.to }) };

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate({ path: "actorId", select: "name role" })
      .sort({ at: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(query.page, query.limit, total) };
};

/** A claim's timeline, oldest first. Customers do not see internal entries. */
export const entityHistory = (entityType: string, entityId: string, includeInternal: boolean) =>
  AuditLog.find({ entityType, entityId, ...(includeInternal ? {} : { internal: false }) })
    .populate({ path: "actorId", select: "name role" })
    .sort({ at: 1, _id: 1 })
    .lean();
