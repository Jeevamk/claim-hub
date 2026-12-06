import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ArrowRight } from "lucide-react";
import { ROLE_LABELS, type Role } from "@claimhub/shared";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorAlert } from "@/components/ui/feedback";
import { Field, Input, PasswordInput } from "@/components/ui/input";
import { AuthLayout } from "@/layout/AuthLayout";
import { errorMessage } from "@/lib/api";

/** Accounts created by `npm run seed` (one per role), shown for demos and reviewers. */
const DEMO_PASSWORD = "Password123!";
const DEMO_ACCOUNTS: Array<{
  role: Role;
  email: string;
  organization: string;
}> = [
  {
    role: "super_admin",
    email: "superadmin@claimhub.test",
    organization: "Platform",
  },
  {
    role: "org_admin",
    email: "admin@northwind.test",
    organization: "Northwind Insurance",
  },
  {
    role: "claims_officer",
    email: "officer@northwind.test",
    organization: "Northwind Insurance",
  },
  {
    role: "reviewer",
    email: "reviewer@northwind.test",
    organization: "Northwind Insurance",
  },
  {
    role: "customer",
    email: "customer@northwind.test",
    organization: "Northwind Insurance",
  },
];
const showDemoAccounts = import.meta.env.VITE_SHOW_DEMO_LOGINS !== "false";

export const LoginPage = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      // RedirectIfAuthenticated takes the user to their home page once the profile loads
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="grid w-full max-w-4xl gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardContent className="p-6 sm:p-8">
            <h1 className="text-xl font-semibold tracking-tight">Sign in</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage insurance claims from submission to decision.
            </p>

            <form onSubmit={submit} className="mt-6 grid gap-4" noValidate>
              {error && (
                <ErrorAlert title="Could not sign in" message={error} />
              )}
              <Field id="email" label="Email">
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                />
              </Field>
              <Field id="password" label="Password">
                <PasswordInput
                  id="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <Link
                to="/forgot-password"
                className="-mt-2 justify-self-end text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                Forgot password?
              </Link>
              <Button
                type="submit"
                size="lg"
                loading={submitting}
                disabled={!email || !password}
              >
                Sign in
              </Button>
            </form>
          </CardContent>
        </Card>

        {showDemoAccounts && (
          <Card className="bg-surface/60">
            <CardContent className="p-6 sm:p-8">
              <h2 className="font-semibold">Demo accounts</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Password for all: {DEMO_PASSWORD}
              </p>
              <ul className="mt-4 grid gap-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <li key={account.email}>
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(account.email);
                        setPassword(DEMO_PASSWORD);
                        setError(null);
                      }}
                      className="group flex w-full items-center gap-3 rounded-md border border-border px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-accent/50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">
                          {ROLE_LABELS[account.role]}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {account.email} · {account.organization}
                        </p>
                      </div>
                      <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </AuthLayout>
  );
};
