import { Router, type RequestHandler } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { AppError } from "../../utils/AppError";
import { hasPermissions } from "../auth/permissions";
import * as controller from "./policy.controller";
import { createPolicySchema, listPoliciesQuery, policyIdParams, updatePolicySchema } from "./policy.validation";

/** Staff (policy:read) or customers (policy:read_own, filtered to their own in the service). */
const canReadPolicies: RequestHandler = (req, _res, next) => {
  const role = req.auth!.role;
  if (hasPermissions(role, ["policy:read"]) || hasPermissions(role, ["policy:read_own"])) return next();
  throw AppError.forbidden();
};

const router = Router();

router.use(authenticate, requireOrganization);

router.get("/", canReadPolicies, validate({ query: listPoliciesQuery }), controller.list);
router.post("/", authorize("policy:manage"), validate({ body: createPolicySchema }), controller.create);
router.get("/:id", canReadPolicies, validate({ params: policyIdParams }), controller.getById);
router.patch(
  "/:id",
  authorize("policy:manage"),
  validate({ params: policyIdParams, body: updatePolicySchema }),
  controller.update,
);

export default router;
