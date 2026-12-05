import type { QueryFilter } from "mongoose";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { hashPassword } from "../auth/auth.service";
import { User, type UserDoc } from "./user.model";
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from "./user.validation";

// Note: none of these functions filter by organization. The tenant plugin adds
// that filter to every query, so a user from another organization is simply
// "not found" (404), which also avoids revealing that it exists.

export const listUsers = async (query: ListUsersQuery) => {
  const filter: QueryFilter<UserDoc> = {};
  if (query.role) filter.role = query.role;
  if (query.isActive !== undefined) filter.isActive = query.isActive;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [items, total] = await Promise.all([
    User.find(filter)
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  return { items, meta: pageMeta(query.page, query.limit, total) };
};

export const getUser = async (id: string) => {
  const user = await User.findById(id).lean();
  if (!user) throw AppError.notFound("User not found");
  return user;
};

export const createUser = async (input: CreateUserInput) => {
  const passwordHash = await hashPassword(input.password);
  const user = await User.create({
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
  });
  return user.toJSON();
};

export const updateUser = async (actorId: string, id: string, input: UpdateUserInput) => {
  // Prevent admins from locking themselves (and possibly the organization) out
  if (actorId === id && (input.role !== undefined || input.isActive === false)) {
    throw AppError.unprocessable("You cannot change your own role or deactivate yourself");
  }

  const user = await User.findByIdAndUpdate(id, input, { returnDocument: "after", runValidators: true }).lean();
  if (!user) throw AppError.notFound("User not found");
  return user;
};
