import { Router } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as controller from "./form.controller";
import {
  createFormSchema,
  formIdParams,
  formVersionParams,
  listFormsQuery,
  publishSchema,
  saveDraftSchema,
  updateFormSchema,
} from "./form.validation";

const router = Router();

router.use(authenticate, requireOrganization);

// Drafts are builder-only (organization admins)
router.get("/", authorize("form:manage"), validate({ query: listFormsQuery }), controller.list);
router.post("/", authorize("form:manage"), validate({ body: createFormSchema }), controller.create);
router.get("/:id", authorize("form:manage"), validate({ params: formIdParams }), controller.getById);
router.patch("/:id", authorize("form:manage"), validate({ params: formIdParams, body: updateFormSchema }), controller.update);
router.put(
  "/:id/draft",
  authorize("form:manage"),
  validate({ params: formIdParams, body: saveDraftSchema }),
  controller.saveDraft,
);
router.post(
  "/:id/publish",
  authorize("form:publish"),
  validate({ params: formIdParams, body: publishSchema }),
  controller.publish,
);

// Published versions are readable by anyone who works with claims
router.get("/:id/versions", authorize("form:read"), validate({ params: formIdParams }), controller.listVersions);
router.get(
  "/:id/versions/:version",
  authorize("form:read"),
  validate({ params: formVersionParams }),
  controller.getVersion,
);

export default router;
