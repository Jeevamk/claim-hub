import { Monitor, Moon, Sun } from "lucide-react";
import { ROLE_LABELS } from "@claimhub/shared";
import { useAuth } from "@/auth/AuthProvider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { cn } from "@/lib/utils";
import { useTheme, type ThemePreference } from "@/theme/ThemeProvider";

const THEMES: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export const SettingsPage = () => {
  const { user, organization } = useAuth();
  const { preference, setPreference } = useTheme();

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>System follows your device's light or dark setting.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
              {THEMES.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={preference === value}
                  onClick={() => setPreference(value)}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-md border border-border px-3 py-4 text-sm transition-colors hover:bg-surface-muted",
                    preference === value && "border-primary bg-accent text-accent-foreground hover:bg-accent",
                  )}
                >
                  <Icon className="size-5" />
                  {label}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Name</dt>
              <dd>{user?.name}</dd>
              <dt className="text-muted-foreground">Email</dt>
              <dd className="break-all">{user?.email}</dd>
              <dt className="text-muted-foreground">Role</dt>
              <dd>{user && ROLE_LABELS[user.role]}</dd>
              <dt className="text-muted-foreground">Organization</dt>
              <dd>{organization?.name ?? "Platform"}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
};
