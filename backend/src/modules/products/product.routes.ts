import { Router } from "express";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import * as controller from "./product.controller";
import { createProductSchema, listProductsQuery, productIdParams, updateProductSchema } from "./product.validation";

const router = Router();

router.use(authenticate, requireOrganization);

router.get("/", authorize("product:read"), validate({ query: listProductsQuery }), controller.list);
router.post("/", authorize("product:manage"), validate({ body: createProductSchema }), controller.create);
router.get("/:id", authorize("product:read"), validate({ params: productIdParams }), controller.getById);
router.patch(
  "/:id",
  authorize("product:manage"),
  validate({ params: productIdParams, body: updateProductSchema }),
  controller.update,
);
router.get("/:id/claim-form", authorize("product:read"), validate({ params: productIdParams }), controller.getClaimForm);

export default router;
