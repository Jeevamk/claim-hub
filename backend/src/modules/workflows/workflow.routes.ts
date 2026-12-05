import { Router } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as controller from "./workflow.controller";
import {
  createWorkflowSchema,
  listWorkflowsQuery,
  publishWorkflowSchema,
  saveWorkflowDraftSchema,
  simulateSchema,
  updateWorkflowSchema,
  workflowIdParams,
  workflowVersionParams,
} from "./workflow.validation";

const router = Router();

router.use(authenticate, requireOrganization);

// Designing workflows (organization admins)
router.get("/", authorize("workflow:manage"), validate({ query: listWorkflowsQuery }), controller.list);
router.post("/", authorize("workflow:manage"), validate({ body: createWorkflowSchema }), controller.create);
router.get("/:id", authorize("workflow:manage"), validate({ params: workflowIdParams }), controller.getById);
router.patch(
  "/:id",
  authorize("workflow:manage"),
  validate({ params: workflowIdParams, body: updateWorkflowSchema }),
  controller.update,
);
router.put(
  "/:id/draft",
  authorize("workflow:manage"),
  validate({ params: workflowIdParams, body: saveWorkflowDraftSchema }),
  controller.saveDraft,
);
router.post(
  "/:id/simulate",
  authorize("workflow:manage"),
  validate({ params: workflowIdParams, body: simulateSchema }),
  controller.simulate,
);
router.post(
  "/:id/publish",
  authorize("workflow:publish"),
  validate({ params: workflowIdParams, body: publishWorkflowSchema }),
  controller.publish,
);

// Published versions: readable by claim handlers
router.get("/:id/versions", authorize("workflow:read"), validate({ params: workflowIdParams }), controller.listVersions);
router.get(
  "/:id/versions/:version",
  authorize("workflow:read"),
  validate({ params: workflowVersionParams }),
  controller.getVersion,
);

export default router;
