import { isValidObjectId } from "mongoose";
import { z } from "zod";

export const paginationQuery = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

/**
 * ?sort=-createdAt style parameter restricted to an allow-list of fields,
 * so clients cannot sort on unindexed or sensitive fields.
 */
export const sortQuery = <const F extends string>(fields: readonly F[], fallback: `${"" | "-"}${F}`) =>
  z
    .string()
    .default(fallback)
    .refine((value) => fields.includes(value.replace(/^-/, "") as F), {
      message: `sort must be one of: ${fields.join(", ")} (prefix with - for descending)`,
    })
    .transform((value): Record<string, 1 | -1> =>
      value.startsWith("-") ? { [value.slice(1)]: -1 } : { [value]: 1 },
    );

export const objectIdParam = z.string().refine(isValidObjectId, { message: "Invalid id" });

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export const pageMeta = (page: number, limit: number, total: number): PageMeta => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

/** Escape user input before using it inside a RegExp (prevents regex injection / ReDoS). */
export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
