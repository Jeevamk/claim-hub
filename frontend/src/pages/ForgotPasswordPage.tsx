import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ArrowLeft, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorAlert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/input";
import { AuthLayout } from "@/layout/AuthLayout";
import { api, errorMessage } from "@/lib/api";

// The Mailpit hint only makes sense where Mailpit runs: locally, or wherever VITE_MAIL_INBOX_URL points
const mailInboxUrl =
  import.meta.env.VITE_MAIL_INBOX_URL ||
  (typeof window !== "undefined" && window.location.hostname === "localhost" ? "http://localhost:8025" : "");
const showDemoHint = import.meta.env.VITE_SHOW_DEMO_LOGINS !== "false" && Boolean(mailInboxUrl);

const BackToSignIn = () => (
  <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline">
    <ArrowLeft className="size-4" aria-hidden /> Back to sign in
  </Link>
);

export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState("");
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // The server answers the same whether or not the email has an account
      const result = await api.post<{ message: string }>("/auth/forgot-password", { email: email.trim() });
      setSentMessage(result.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <Card className="w-full max-w-md">
        <CardContent className="p-6 sm:p-8">
          {sentMessage ? (
            <div className="grid gap-4">
              <MailCheck className="size-8 text-primary" aria-hidden />
              <h1 className="text-xl font-semibold tracking-tight">Check your email</h1>
              <p className="text-sm text-muted-foreground">{sentMessage} The link works once and expires after a short time.</p>
              {showDemoHint && (
                <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-muted-foreground">
                  Demo: emails go to the inbox at{" "}
                  <a href={mailInboxUrl} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                    {mailInboxUrl.replace(/^https?:\/\//, "")}
                  </a>{" "}
                  (Mailpit), or to the API server log when no mail server is set.
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <BackToSignIn />
                <Button variant="outline" size="sm" onClick={() => setSentMessage(null)}>
                  Use a different email
                </Button>
              </div>
            </div>
          ) : (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Forgot your password?</h1>
              <p className="mt-1 text-sm text-muted-foreground">Enter the email you sign in with and we'll send you a link to choose a new one.</p>
              <form onSubmit={submit} className="mt-6 grid gap-4" noValidate>
                {error && <ErrorAlert title="Could not send the link" message={error} />}
                <Field id="email" label="Email">
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                  />
                </Field>
                <Button type="submit" size="lg" loading={submitting} disabled={!email.trim()}>
                  Send reset link
                </Button>
                <BackToSignIn />
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </AuthLayout>
  );
};
