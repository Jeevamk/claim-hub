import { model, Schema } from "mongoose";

const claimSchema = new Schema(
  {
    policyNumber: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: ["submitted"], default: "submitted", required: true },
  },
  { timestamps: true },
);

export const Claim = model("Claim", claimSchema);
