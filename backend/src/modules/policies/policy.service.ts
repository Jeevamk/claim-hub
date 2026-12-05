import type { QueryFilter } from "mongoose";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { formatNumber, nextSequence } from "../counters/counter.model";
import { Product } from "../products/product.model";
import { User } from "../users/user.model";
import { Policy, type PolicyDoc } from "./policy.model";
import type { CreatePolicyInput, ListPoliciesQuery, UpdatePolicyInput } from "./policy.validation";

/** Who is asking: staff see every policy, customers only their own. */
export interface PolicyViewer {
  userId: string;
  canReadAll: boolean;
}

const ownershipFilter = (viewer: PolicyViewer): QueryFilter<PolicyDoc> =>
  viewer.canReadAll ? {} : { customerId: viewer.userId };

const POPULATE = [
  { path: "productId", select: "name code insuranceType" },
  { path: "customerId", select: "name email" },
];

export const createPolicy = async (input: CreatePolicyInput, actorId: string) => {
  // Both lookups are tenant-scoped: an id from another organization is "not found"
  const customer = await User.exists({ _id: input.customerId, role: "customer", isActive: true });
  if (!customer) throw new AppError(422, "INVALID_CUSTOMER", "The selected customer does not exist or is inactive");

  const product = await Product.exists({ _id: input.productId, status: "active" });
  if (!product) throw new AppError(422, "INVALID_PRODUCT", "The selected product does not exist or is archived");

  const policyNumber = formatNumber("POL", await nextSequence("policy"));
  const policy = await Policy.create({ ...input, policyNumber, createdBy: actorId });
  return policy.toJSON();
};

export const listPolicies = async (query: ListPoliciesQuery, viewer: PolicyViewer) => {
  const filter: QueryFilter<PolicyDoc> = {};
  if (query.customerId) filter.customerId = query.customerId;
  if (query.productId) filter.productId = query.productId;
  if (query.status) filter.status = query.status;
  if (query.search) filter.policyNumber = new RegExp(escapeRegex(query.search), "i");
  // Applied last so a customer's ?customerId=someone-else cannot override it
  Object.assign(filter, ownershipFilter(viewer));

  const [items, total] = await Promise.all([
    Policy.find(filter)
      .populate(POPULATE)
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Policy.countDocuments(filter),
  ]);
  return { items, meta: pageMeta(query.page, query.limit, total) };
};

export const getPolicy = async (id: string, viewer: PolicyViewer) => {
  const policy = await Policy.findOne({ _id: id, ...ownershipFilter(viewer) }).populate(POPULATE).lean();
  if (!policy) throw AppError.notFound("Policy not found");
  return policy;
};

export const updatePolicy = async (id: string, input: UpdatePolicyInput) => {
  const policy = await Policy.findById(id);
  if (!policy) throw AppError.notFound("Policy not found");

  if (input.endDate && input.endDate <= policy.startDate) {
    throw AppError.unprocessable("End date must be after the start date");
  }

  policy.set(input);
  await policy.save();
  return policy.toJSON();
};
