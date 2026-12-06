import { createHash, randomBytes } from "node:crypto";
import type { Types } from "mongoose";
import { env } from "../../config/env";
import { runAsSystem, runInOrganization } from "../../context/requestContext";
import { AppError } from "../../utils/AppError";
import { escapeHtml, sendMail } from "../../utils/mailer";
import { recordAudit, SYSTEM_ACTOR, type AuditActor } from "../audit/audit.service";
import { Organization } from "../organizations/organization.model";
import { User } from "../users/user.model";
import { hashPassword } from "./auth.service";
import type { ForgotPasswordInput, ResetPasswordInput } from "./auth.validation";

/** Only this hash is stored; the token itself exists only in the email. */
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Audit entries belong to an organization; Super Admins have none, so theirs are not recorded. */
const auditForUser = async (
  user: { _id: Types.ObjectId; organizationId?: Types.ObjectId | null },
  action: string,
  actor: AuditActor,
) => {
  if (!user.organizationId) return;
  await runInOrganization(String(user.organizationId), () =>
    recordAudit([{ entityType: "user", entityId: user._id, action, actor }]),
  );
};

const resetEmail = (name: string, link: string) => {
  const minutes = env.RESET_TOKEN_TTL_MINUTES;
  return {
    subject: "Reset your ClaimHub password",
    text: [
      `Hello ${name},`,
      "",
      "We received a request to reset your ClaimHub password. Open this link to choose a new one:",
      link,
      "",
      `The link works once and expires in ${minutes} minutes.`,
      "If you did not ask for this, you can ignore this email; your password stays the same.",
    ].join("\n"),
    html: `<p>Hello ${escapeHtml(name)},</p>
<p>We received a request to reset your ClaimHub password.</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;background:#13806a;color:#fff;border-radius:6px;text-decoration:none">Choose a new password</a></p>
<p>Or copy this link: <br>${escapeHtml(link)}</p>
<p>The link works once and expires in ${minutes} minutes. If you did not ask for this, you can ignore this email; your password stays the same.</p>`,
  };
};

const changedEmail = (name: string) => ({
  subject: "Your ClaimHub password was changed",
  text: `Hello ${name},\n\nYour ClaimHub password was just changed and every other session was signed out.\nIf this was not you, contact your administrator straight away.`,
  html: `<p>Hello ${escapeHtml(name)},</p><p>Your ClaimHub password was just changed and every other session was signed out.</p><p>If this was not you, contact your administrator straight away.</p>`,
});

/**
 * Emails a one-time reset link if an active account exists for this email.
 * Says nothing either way: the caller always answers the same, so nobody can
 * use this endpoint to find out which emails have accounts.
 */
export const requestPasswordReset = async ({ email }: ForgotPasswordInput) => {
  const user = await runAsSystem(() => User.findOne({ email }).select("name email organizationId isActive").lean());
  if (!user?.isActive) return;

  if (user.organizationId) {
    const organization = await Organization.findById(user.organizationId).select("status").lean();
    if (organization?.status !== "active") return;
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.RESET_TOKEN_TTL_MINUTES * 60_000);
  // Replaces any earlier link, so only the newest email works
  await runAsSystem(() =>
    User.updateOne({ _id: user._id }, { $set: { passwordResetTokenHash: hashToken(token), passwordResetExpiresAt: expiresAt } }),
  );
  await auditForUser(user, "user.password_reset_requested", SYSTEM_ACTOR);

  const link = `${env.CLIENT_URL}/reset-password?token=${token}`;
  await sendMail({ to: user.email, ...resetEmail(user.name, link) });
};

/** Sets a new password from a valid link. The link works once, then is gone. */
export const resetPassword = async ({ token, password }: ResetPasswordInput) => {
  const passwordHash = await hashPassword(password);
  const now = new Date();

  // One atomic update: two requests with the same link cannot both succeed
  const user = await runAsSystem(() =>
    User.findOneAndUpdate(
      { passwordResetTokenHash: hashToken(token), passwordResetExpiresAt: { $gt: now }, isActive: true },
      {
        $set: { passwordHash, passwordChangedAt: now },
        $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 },
      },
      { returnDocument: "after" },
    )
      .select("name email role organizationId")
      .lean(),
  );
  if (!user) {
    throw new AppError(400, "INVALID_RESET_TOKEN", "This reset link is invalid or has expired. Please request a new one.");
  }

  await auditForUser(user, "user.password_reset", { userId: String(user._id), role: user.role });
  // A heads-up in case it was not them; the reset itself already succeeded
  sendMail({ to: user.email, ...changedEmail(user.name) }).catch((error: unknown) =>
    console.error("[mail] Could not send the password-changed email:", error),
  );
};
