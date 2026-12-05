import { Router } from "express";
import { z } from "zod";
import { Claim } from "./claim.model";

const router = Router();
const submissionSchema = z.object({
  policyNumber: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(2000),
});

router.post("/", async (req, res) => {
  const submission = submissionSchema.safeParse(req.body);

  if (!submission.success) {
    res.status(400).json({
      success: false,
      message: "Invalid claim submission",
      errors: z.treeifyError(submission.error),
    });
    return;
  }

  try {
    const claim = await Claim.create(submission.data);
    res.status(201).json({ success: true, data: claim });
  } catch (error) {
    console.error("Could not create claim:", error);
    res.status(500).json({ success: false, message: "Could not create claim" });
  }
});

export default router;
