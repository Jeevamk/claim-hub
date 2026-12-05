import { model, Schema } from "mongoose";
import { organizationField, tenantPlugin } from "../../plugins/tenantPlugin";

/**
 * Per-organization sequences for human-readable numbers (POL-2026-000042,
 * CLM-2026-000107). One atomic $inc per number: no race between concurrent
 * requests, no scanning for the current maximum.
 */
const counterSchema = new Schema(
  {
    organizationId: organizationField,
    name: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { versionKey: false },
);

counterSchema.plugin(tenantPlugin);
counterSchema.index({ organizationId: 1, name: 1 }, { unique: true });

const Counter = model("Counter", counterSchema);

/** Next value of a named sequence in the current organization (starts at 1). */
export const nextSequence = async (name: string): Promise<number> => {
  // The tenant plugin adds organizationId to the filter, and MongoDB copies
  // equality conditions from the filter into an upserted document.
  const counter = await Counter.findOneAndUpdate(
    { name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: false },
  ).lean();
  return counter!.seq;
};

export const formatNumber = (prefix: string, seq: number, year = new Date().getUTCFullYear()) =>
  `${prefix}-${year}-${String(seq).padStart(6, "0")}`;
