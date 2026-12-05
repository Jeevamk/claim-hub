import { Schema, Types, type Aggregate, type Query } from "mongoose";
import { getContext } from "../context/requestContext";

export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantIsolationError";
  }
}

/**
 * The organizationId field. Spread it into the schema definition (rather than
 * letting the plugin add it) so Mongoose's type inference sees the field.
 */
export const organizationField = {
  type: Schema.Types.ObjectId,
  ref: "Organization",
  required: true,
  immutable: true,
  index: true,
} as const;

/** For User only: Super Admins belong to no organization. */
export const optionalOrganizationField = {
  type: Schema.Types.ObjectId,
  ref: "Organization",
  default: null,
  immutable: true,
  index: true,
} as const;

/**
 * The organization every query must be limited to. Returns null only for
 * trusted system code that is not acting inside an organization.
 * Throws if there is no context at all: an unscoped query is a bug, and it
 * fails loudly instead of quietly returning every organization's data.
 */
const resolveOrganizationScope = (): string | null => {
  const context = getContext();

  if (!context) {
    throw new TenantIsolationError("Tenant-scoped query ran outside a request or system context");
  }
  if (context.organizationId) return context.organizationId;
  if (context.isSystem) return null;

  throw new TenantIsolationError("No organization selected for a tenant-scoped query");
};

const QUERY_HOOKS: Array<
  | "countDocuments"
  | "deleteMany"
  | "deleteOne"
  | "distinct"
  | "find"
  | "findOne"
  | "findOneAndDelete"
  | "findOneAndReplace"
  | "findOneAndUpdate"
  | "replaceOne"
  | "updateMany"
  | "updateOne"
> = [
  "countDocuments",
  "deleteMany",
  "deleteOne",
  "distinct",
  "find",
  "findOne",
  "findOneAndDelete",
  "findOneAndReplace",
  "findOneAndUpdate",
  "replaceOne",
  "updateMany",
  "updateOne",
];

/**
 * Enforces organizationId on every read and write of a schema:
 *  - queries and aggregations get an organizationId filter added automatically
 *  - new documents are stamped with the current organization
 *  - writing a document that belongs to another organization throws
 *
 * Not covered (do not use on tenant models): Model.bulkWrite and the raw
 * Model.collection driver API, which bypass Mongoose middleware.
 */
export function tenantPlugin(schema: Schema) {
  if (!schema.path("organizationId")) {
    throw new Error("tenantPlugin: add `organizationId: organizationField` to the schema first");
  }

  schema.pre(QUERY_HOOKS, { document: false, query: true }, function (this: Query<unknown, unknown>) {
    const organizationId = resolveOrganizationScope();
    // AND-ed onto the caller's filter: asking for another organization's
    // data (e.g. { organizationId: other }) matches nothing.
    if (organizationId) this.and([{ organizationId }]);
  });

  schema.pre("aggregate", function (this: Aggregate<unknown>) {
    const organizationId = resolveOrganizationScope();
    if (organizationId) {
      this.pipeline().unshift({ $match: { organizationId: new Types.ObjectId(organizationId) } });
    }
  });

  schema.pre("estimatedDocumentCount", function () {
    if (resolveOrganizationScope()) {
      throw new TenantIsolationError("estimatedDocumentCount cannot be scoped; use countDocuments");
    }
  });

  schema.pre("bulkWrite", function () {
    if (resolveOrganizationScope()) {
      throw new TenantIsolationError("bulkWrite bypasses tenant scoping and is not allowed here");
    }
  });

  // 'validate' runs before 'save', so a stamped organizationId passes the required check.
  schema.pre("validate", function () {
    const organizationId = resolveOrganizationScope();
    if (!organizationId) return; // system code must set organizationId explicitly

    const current = this.get("organizationId") as Types.ObjectId | null | undefined;

    if (current == null) {
      if (this.isNew) this.set("organizationId", organizationId);
      return;
    }
    if (!current.equals(organizationId)) {
      throw new TenantIsolationError("Document belongs to a different organization");
    }
  });

  schema.pre("insertMany", function (docs: Array<{ organizationId?: unknown }>) {
    const organizationId = resolveOrganizationScope();
    if (!organizationId) return;

    for (const doc of docs) {
      if (doc.organizationId == null) {
        doc.organizationId = organizationId;
      } else if (String(doc.organizationId) !== organizationId) {
        throw new TenantIsolationError("insertMany document belongs to a different organization");
      }
    }
  });
}
