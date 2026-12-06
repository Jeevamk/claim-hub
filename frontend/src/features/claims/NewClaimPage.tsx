import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";
import { errorMessage } from "@/lib/api";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { usePolicies } from "@/features/policies/MyPoliciesPage";
import { useCreateDraft } from "./api";

/**
 * Step 1 of a claim: choose the policy it is for. Creating the draft pins the
 * product's current form version, so later form changes never affect it.
 */
export const NewClaimPage = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const policies = usePolicies();
  const create = useCreateDraft();
  const [selected, setSelected] = useState(params.get("policy") ?? "");

  const today = new Date();
  const active = (policies.data?.data ?? []).filter((p) => p.status === "active" && new Date(p.endDate) >= today);

  const start = () =>
    create.mutate(selected, {
      onSuccess: (draft) => navigate(`/claims/${draft._id}/edit`, { replace: true }),
    });

  return (
    <>
      <PageHeader title="New claim" description="Which policy is this claim for?" />
      {policies.isError && <ErrorAlert message={errorMessage(policies.error)} />}
      {policies.isPending ? (
        <Skeleton className="h-40" />
      ) : active.length === 0 ? (
        <Card>
          <EmptyState icon={<ShieldCheck />} title="No active policies" description="You need an active policy to make a claim." />
        </Card>
      ) : (
        <div className="grid max-w-3xl gap-4">
          <div role="radiogroup" aria-label="Policy" className="grid gap-3 sm:grid-cols-2">
            {active.map((policy) => (
              <label
                key={policy._id}
                className={cn(
                  "flex cursor-pointer flex-col gap-1 rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary/50",
                  selected === policy._id && "border-primary bg-accent/50",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{policy.productId.name}</span>
                  <input
                    type="radio"
                    name="policy"
                    value={policy._id}
                    checked={selected === policy._id}
                    onChange={() => setSelected(policy._id)}
                    className="accent-primary"
                  />
                </span>
                <span className="text-xs text-muted-foreground">
                  {policy.policyNumber}
                  {policy.insuredItem && ` · ${policy.insuredItem}`}
                </span>
                <span className="text-xs text-muted-foreground">
                  Covered until {formatDate(policy.endDate)} · {formatMoney(policy.sumInsured)}
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={start} disabled={!selected} loading={create.isPending}>
              Start claim <ArrowRight />
            </Button>
            <Button asChild variant="ghost">
              <Link to="/my-claims">Cancel</Link>
            </Button>
          </div>
        </div>
      )}
    </>
  );
};
