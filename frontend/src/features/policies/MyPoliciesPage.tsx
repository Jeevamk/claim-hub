import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { FilePlus2, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/utils";

export interface PolicySummary {
  _id: string;
  policyNumber: string;
  startDate: string;
  endDate: string;
  sumInsured: number;
  status: "active" | "cancelled";
  insuredItem?: string;
  productId: { _id: string; name: string; code: string; insuranceType: string };
}

export const usePolicies = () =>
  useQuery({
    queryKey: ["policies", "mine"],
    queryFn: () => api.page<PolicySummary>("/policies", { limit: 100, sort: "-createdAt" }),
  });

/** The customer's policies, each with a shortcut to start a claim. */
export const MyPoliciesPage = () => {
  const policies = usePolicies();

  return (
    <>
      <PageHeader title="My policies" />
      {policies.isError && <ErrorAlert message={errorMessage(policies.error)} />}
      {policies.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : !policies.data?.data.length ? (
        <Card>
          <EmptyState icon={<ShieldCheck />} title="No policies yet" description="Policies issued to you by your insurer appear here." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {policies.data.data.map((policy) => {
            const active = policy.status === "active" && new Date(policy.endDate) >= new Date();
            return (
              <Card key={policy._id} className="flex flex-col">
                <CardContent className="flex flex-1 flex-col gap-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-semibold">{policy.productId.name}</h2>
                      <p className="text-xs text-muted-foreground">{policy.policyNumber}</p>
                    </div>
                    <Badge tone={active ? "success" : "neutral"}>{active ? "Active" : policy.status === "cancelled" ? "Cancelled" : "Expired"}</Badge>
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                    {policy.insuredItem && (
                      <>
                        <dt className="text-muted-foreground">Insured</dt>
                        <dd className="truncate">{policy.insuredItem}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Cover</dt>
                    <dd>
                      {formatDate(policy.startDate)} – {formatDate(policy.endDate)}
                    </dd>
                    <dt className="text-muted-foreground">Sum insured</dt>
                    <dd>{formatMoney(policy.sumInsured)}</dd>
                  </dl>
                  {active && (
                    <Button asChild variant="outline" className="mt-auto">
                      <Link to={`/claims/new?policy=${policy._id}`}>
                        <FilePlus2 /> Start a claim
                      </Link>
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
};
