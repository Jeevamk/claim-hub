import type { ClientSession, QueryFilter, Types } from "mongoose";
import { AppError } from "../../utils/AppError";
import { pageMeta } from "../../utils/pagination";
import type { Role } from "../auth/permissions";
import { User } from "../users/user.model";
import { Notification, type NotificationDoc, type NotificationType } from "./notification.model";

export interface NotificationPayload {
  type: NotificationType;
  title: string;
  message: string;
  claimId?: Types.ObjectId | string;
}

type Id = Types.ObjectId | string;

/** Creates one notification per distinct recipient (inside the caller's transaction). */
export const notify = async (recipients: Id[], payload: NotificationPayload, session?: ClientSession) => {
  const unique = [...new Set(recipients.map(String))];
  if (!unique.length) return;
  await Notification.create(
    unique.map((userId) => ({ ...payload, userId })),
    { session, ordered: true },
  );
};

/** Active staff of the current organization holding any of these roles. */
export const staffWithRoles = async (roles: string[], session?: ClientSession) => {
  if (!roles.length) return [];
  const users = await User.find({ role: { $in: roles as Role[] }, isActive: true }).select("_id").session(session ?? null).lean();
  return users.map((user) => user._id);
};

export const listNotifications = async (userId: string, query: { page: number; limit: number; unread?: boolean }) => {
  const filter: QueryFilter<NotificationDoc> = { userId };
  if (query.unread) filter.readAt = null;

  const [items, total, unread] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  return { items, meta: { ...pageMeta(query.page, query.limit, total), unread } };
};

export const markRead = async (userId: string, id: string) => {
  // Filtering by userId means nobody can mark another user's notifications
  const notification = await Notification.findOneAndUpdate(
    { _id: id, userId },
    { $set: { readAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
  if (!notification) throw AppError.notFound("Notification not found");
  return notification;
};

export const markAllRead = async (userId: string) => {
  const result = await Notification.updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
  return { updated: result.modifiedCount };
};
