import { Router, type RequestHandler } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { AppError } from "../../utils/AppError";
import { hasPermissions } from "../auth/permissions";
import * as controller from "./claim.controller";
import {
  assignSchema,
  claimActionSchema,
  claimIdParams,
  createClaimSchema,
  listClaimsQuery,
  respondSchema,
  updateAnswersSchema,
} from "./claim.validation";

/** Customers (own claims) or staff (all claims); the service applies the matching filter. */
const canReadClaims: RequestHandler = (req, _res, next) => {
  const role = req.auth!.role;
  if (hasPermissions(role, ["claim:read_all"]) || hasPermissions(role, ["claim:read_own"])) return next();
  throw AppError.forbidden();
};

const router = Router();

router.use(authenticate, requireOrganization);

router.get("/", canReadClaims, validate({ query: listClaimsQuery }), controller.list);
router.get("/:id", canReadClaims, validate({ params: claimIdParams }), controller.getById);

// Customer: drafts, submission and answering information requests
router.post("/", authorize("claim:create"), validate({ body: createClaimSchema }), controller.create);
router.patch(
  "/:id/answers",
  authorize("claim:create"),
  validate({ params: claimIdParams, body: updateAnswersSchema }),
  controller.updateAnswers,
);
router.post("/:id/submit", authorize("claim:create"), validate({ params: claimIdParams }), controller.submit);
router.delete("/:id", authorize("claim:create"), validate({ params: claimIdParams }), controller.remove);
router.post(
  "/:id/respond",
  authorize("claim:create"),
  validate({ params: claimIdParams, body: respondSchema }),
  controller.respond,
);

// Staff: workflow actions and assignment
router.post("/:id/actions", validate({ params: claimIdParams, body: claimActionSchema }), controller.act);
router.get("/:id/assignees", authorize("claim:assign"), validate({ params: claimIdParams }), controller.assignees);
router.post(
  "/:id/assign",
  authorize("claim:assign"),
  validate({ params: claimIdParams, body: assignSchema }),
  controller.assign,
);

export default router;
