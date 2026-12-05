import { Router } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as controller from "./user.controller";
import { createUserSchema, listUsersQuery, updateUserSchema, userIdParams } from "./user.validation";

const router = Router();

// Users always belong to an organization; a Super Admin must pick one first.
router.use(authenticate, requireOrganization);

router.get("/", authorize("user:read"), validate({ query: listUsersQuery }), controller.list);
router.post("/", authorize("user:manage"), validate({ body: createUserSchema }), controller.create);
router.get("/:id", authorize("user:read"), validate({ params: userIdParams }), controller.getById);
router.patch(
  "/:id",
  authorize("user:manage"),
  validate({ params: userIdParams, body: updateUserSchema }),
  controller.update,
);

export default router;
