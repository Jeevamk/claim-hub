import type { Schema } from "mongoose";

export class ImmutableRecordError extends Error {
  constructor(modelName: string) {
    super(`${modelName} records are immutable once created`);
    this.name = "ImmutableRecordError";
  }
}

const BLOCKED_QUERIES = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "findOneAndReplace",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
] as const;

/**
 * Makes a collection insert-only at the model level. Published form and
 * workflow versions use this: a claim stores the id of the version it was
 * submitted under, so that version must never change, even through a bug in
 * our own code. (Like the tenant plugin, this cannot stop raw driver access.)
 */
export function immutablePlugin(schema: Schema, options: { modelName: string }) {
  for (const operation of BLOCKED_QUERIES) {
    schema.pre(operation, { document: false, query: true }, function () {
      throw new ImmutableRecordError(options.modelName);
    });
  }

  schema.pre(["updateOne", "deleteOne"], { document: true, query: false }, function () {
    throw new ImmutableRecordError(options.modelName);
  });

  schema.pre("save", function () {
    if (!this.isNew) throw new ImmutableRecordError(options.modelName);
  });

  schema.pre("bulkWrite", function () {
    throw new ImmutableRecordError(options.modelName);
  });
}
