import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorAlert } from "@/components/ui/feedback";
import { Field, PasswordInput } from "@/components/ui/input";
import { AuthLayout } from "@/layout/AuthLayout";
import { api, ApiError, errorMessage } from "@/lib/api";

const MIN_LENGTH = 8;
const MAX_LENGTH = 72;

const RequestNewLink = () => (
  <Link to="/forgot-password" className="shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline">
    Request a new link
  </Link>
);

/** Opened from the link in the reset email: /reset-password?token=... */
export const ResetPasswordPage = () => {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const { status, logout } = useAuth();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [linkError, setLinkError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const problems: typeof errors = {};
    if (password.length < MIN_LENGTH) problems.password = `Password must be at least ${MIN_LENGTH} characters`;
    else if (password.length > MAX_LENGTH) problems.password = `Password must be at most ${MAX_LENGTH} characters`;
    if (confirm !== password) problems.confirm = "The passwords do not match";
    setErrors(problems);
    if (Object.keys(problems).length) return;

    setSubmitting(true);
    try {
      await api.post("/auth/reset-password", { token, password });
      // The reset signs out every earlier session, including one in this browser
      if (status === "authenticated") logout();
      toast.success("Password changed. Sign in with your new password.");
      navigate("/login", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "INVALID_RESET_TOKEN") setLinkError(err.message);
      else if (err instanceof ApiError && err.fieldErrors.password) setErrors({ password: err.fieldErrors.password });
      else setError(errorMessage(err));
      setSubmitting(false);
    }
  };

  const invalidLink = !token ? "This page needs the link from your reset email. Open the link again, or request a new one." : linkError;

  return (
    <AuthLayout>
      <Card className="w-full max-w-md">
        <CardContent className="p-6 sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight">Choose a new password</h1>
          <p className="mt-1 text-sm text-muted-foreground">Use at least {MIN_LENGTH} characters. You'll be signed out everywhere else.</p>

          {invalidLink ? (
            <div className="mt-6 grid gap-4">
              <ErrorAlert title="This link can't be used" message={invalidLink} action={<RequestNewLink />} />
              <Link to="/login" className="text-sm text-primary underline-offset-4 hover:underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-6 grid gap-4" noValidate>
              {error && <ErrorAlert title="Could not change the password" message={error} />}
              <Field id="new-password" label="New password" error={errors.password}>
                <PasswordInput
                  id="new-password"
                  autoComplete="new-password"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? "new-password-error" : undefined}
                />
              </Field>
              <Field id="confirm-password" label="Confirm new password" error={errors.confirm}>
                <PasswordInput
                  id="confirm-password"
                  autoComplete="new-password"
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  aria-invalid={Boolean(errors.confirm)}
                  aria-describedby={errors.confirm ? "confirm-password-error" : undefined}
                />
              </Field>
              <Button type="submit" size="lg" loading={submitting} disabled={!password || !confirm}>
                Change password
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </AuthLayout>
  );
};
