import { Router, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../../config/env";
import { authenticate, authorize, requireOrganization } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { AppError } from "../../utils/AppError";
import { objectIdParam } from "../../utils/pagination";
import { hasPermissions } from "../auth/permissions";
import type { ClaimActor } from "../claims/claim.helpers";
import * as documentService from "./document.service";

// Files are held in memory only long enough to check and store them
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
});

const idParams = z.object({ id: objectIdParam });
const uploadBody = z.object({
  documentKey: z.string().trim().max(64).optional(),
  fieldKey: z.string().trim().max(64).optional(),
});
const verifyBody = z.object({ status: z.enum(["verified", "rejected"]), reason: z.string().trim().max(1000).optional() });
const commentBody = z.object({ text: z.string().trim().min(1).max(2000), internal: z.boolean().optional() });

const actorOf = (req: Request): ClaimActor => ({
  userId: req.auth!.userId,
  role: req.auth!.role,
  canReadAll: hasPermissions(req.auth!.role, ["claim:read_all"]),
});

const canReadClaims: RequestHandler = (req, _res, next) => {
  const role = req.auth!.role;
  if (hasPermissions(role, ["claim:read_all"]) || hasPermissions(role, ["claim:read_own"])) return next();
  throw AppError.forbidden();
};

/** Header-safe Content-Disposition with a UTF-8 file name (RFC 6266 / 5987). */
const contentDisposition = (fileName: string) => {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
};

const router = Router();
// Authentication runs before multer, so anonymous requests never get their upload buffered
const guard = [authenticate, requireOrganization];

router.post(
  "/claims/:id/documents",
  ...guard,
  authorize("document:upload"),
  upload.single("file"),
  validate({ params: idParams, body: uploadBody }),
  async (req: Request, res: Response) => {
    if (!req.file) throw AppError.badRequest('Attach the file in a "file" form field');
    const document = await documentService.uploadDocument(
      String(req.params.id),
      { buffer: req.file.buffer, originalName: req.file.originalname, ...req.body },
      actorOf(req),
    );
    res.status(201).json({ success: true, data: document });
  },
);

router.get("/claims/:id/documents", ...guard, canReadClaims, validate({ params: idParams }), async (req: Request, res: Response) => {
  res.json({ success: true, data: await documentService.listDocuments(String(req.params.id), actorOf(req)) });
});

router.get("/documents/:id/download", ...guard, canReadClaims, validate({ params: idParams }), async (req: Request, res: Response) => {
  const { document, stream } = await documentService.openDocument(String(req.params.id), actorOf(req));
  res.setHeader("Content-Type", document.mimeType);
  res.setHeader("Content-Length", String(document.size));
  res.setHeader("Content-Disposition", contentDisposition(document.originalName));
  res.setHeader("Cache-Control", "private, no-store");
  stream.on("error", () => res.destroy());
  stream.pipe(res);
});

router.patch(
  "/documents/:id/verification",
  ...guard,
  authorize("document:verify"),
  validate({ params: idParams, body: verifyBody }),
  async (req: Request, res: Response) => {
    res.json({ success: true, data: await documentService.verifyDocument(String(req.params.id), req.body, actorOf(req)) });
  },
);

router.post(
  "/documents/:id/comments",
  ...guard,
  canReadClaims,
  validate({ params: idParams, body: commentBody }),
  async (req: Request, res: Response) => {
    res.status(201).json({ success: true, data: await documentService.addComment(String(req.params.id), req.body, actorOf(req)) });
  },
);

router.delete("/documents/:id", ...guard, authorize("claim:create"), validate({ params: idParams }), async (req: Request, res: Response) => {
  await documentService.deleteDocument(String(req.params.id), actorOf(req));
  res.status(204).end();
});

export default router;
