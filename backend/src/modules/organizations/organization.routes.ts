import { Router } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as controller from "./organization.controller";
import {
  createOrganizationSchema,
  listOrganizationsQuery,
  organizationIdParams,
  updateOrganizationSchema,
} from "./organization.validation";

const router = Router();

router.use(authenticate);

// The caller's own organization (any role, including customers)
router.get("/current", authorize("organization:read"), requireOrganization, controller.getCurrent);

// Platform administration (Super Admin)
router.post(
  "/",
  authorize("organization:manage"),
  validate({ body: createOrganizationSchema }),
  controller.create,
);
router.get(
  "/",
  authorize("organization:manage"),
  validate({ query: listOrganizationsQuery }),
  controller.list,
);
router.get(
  "/:id",
  authorize("organization:manage"),
  validate({ params: organizationIdParams }),
  controller.getById,
);
router.patch(
  "/:id",
  authorize("organization:manage"),
  validate({ params: organizationIdParams, body: updateOrganizationSchema }),
  controller.update,
);

export default router;
