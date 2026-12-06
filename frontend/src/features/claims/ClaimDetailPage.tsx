import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Flag, Pencil, ShieldAlert } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/input";
import { ApiError, errorMessage } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/utils";
import { useClaim, useRespondToInfoRequest } from "./api";
import { ClaimAnswers } from "./ClaimAnswers";
import { ClaimDocuments } from "./ClaimDocuments";
import { ClaimTimeline } from "./ClaimTimeline";
import { DecisionPanel } from "./DecisionPanel";
import { DueBadge, flagLabel, PriorityBadge, StatusBadge } from "./status";
import type { ClaimDetail } from "./types";

const Meta = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="truncate font-medium">{children}</p>
  </div>
);

/** One claim, for staff and customers alike; what each sees and can do comes from the API. */
export const ClaimDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const query = useClaim(id);
  const isStaff = can("claim:read_all");

  if (query.isPending) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (query.isError) {
    return query.error instanceof ApiError && query.error.status === 404 ? (
      <EmptyState icon={<ShieldAlert />} title="Claim not found" description="It may not exist, or you may not have access to it." />
    ) : (
      <ErrorAlert message={errorMessage(query.error)} />
    );
  }

  const detail = query.data;
  const { claim } = detail;

  return (
    <>
      <div className="mb-5">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight sm:text-xl">{claim.claimNumber ?? "Draft claim"}</h1>
          <StatusBadge status={claim.status} />
          <PriorityBadge priority={claim.priority} />
          {isStaff && claim.status === "in_review" && <DueBadge dueAt={claim.dueAt} />}
          {claim.workflow?.escalated && <Badge tone="warning">Escalated</Badge>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:flex sm:flex-wrap">
          <Meta label="Product">{claim.productId.name}</Meta>
          {isStaff && <Meta label="Customer">{claim.customerId.name}</Meta>}
          <Meta label="Claim amount">{formatMoney(claim.amount, claim.currency)}</Meta>
          <Meta label="Policy">{claim.policyId.policyNumber}</Meta>
          <Meta label="Incident date">{formatDate(claim.incidentDate)}</Meta>
          {claim.submittedAt && <Meta label="Submitted">{formatDate(claim.submittedAt)}</Meta>}
          {isStaff && claim.assignedTo && <Meta label="Assigned to">{claim.assignedTo.name}</Meta>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-4 lg:row-start-1">
          <Card>
            <CardHeader>
              <CardTitle>Evidence</CardTitle>
            </CardHeader>
            <CardContent>
              <ClaimDocuments claim={claim} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Claim details</CardTitle>
              <span className="text-xs text-muted-foreground">
                Form version {claim.formVersion}
                {claim.workflowVersion && ` · Workflow version ${claim.workflowVersion}`}
              </span>
            </CardHeader>
            <CardContent>
              {detail.formVersion ? (
                <ClaimAnswers schema={detail.formVersion.schema} answers={claim.answers} />
              ) : (
                <p className="text-sm text-muted-foreground">The form for this claim is unavailable.</p>
              )}
            </CardContent>
          </Card>

          {claim.infoRequests.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Information requests</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {claim.infoRequests.map((request) => (
                  <div key={request._id} className="rounded-md border border-border p-3 text-sm">
                    <p className="text-xs text-muted-foreground">Requested {formatDate(request.requestedAt)}</p>
                    <p className="mt-0.5">{request.message}</p>
                    {request.response ? (
                      <div className="mt-2 border-l-2 border-primary pl-3">
                        <p className="text-xs text-muted-foreground">Reply, {formatDate(request.respondedAt)}</p>
                        <p>{request.response}</p>
                      </div>
                    ) : (
                      <Badge tone="warning" className="mt-2">
                        Waiting for reply
                      </Badge>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        {/* On phones the decision comes first (it is what staff open the claim for); on laptops it sits on the right */}
        <div className="order-first content-start lg:order-none lg:col-start-2 lg:row-start-1">
          <SidePanel detail={detail} isStaff={isStaff} />
        </div>
      </div>
    </>
  );
};

/** Decision (staff) or next step (customer), then flags and the progress timeline. */
const SidePanel = ({ detail, isStaff }: { detail: ClaimDetail; isStaff: boolean }) => {
  const { claim } = detail;
  return (
    <div className="grid gap-4">
      {isStaff ? (
        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent>
            <DecisionPanel detail={detail} />
          </CardContent>
        </Card>
      ) : (
        <CustomerNextStep detail={detail} />
      )}

      {isStaff && claim.flags.length > 0 && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Flag className="size-4 text-muted-foreground" aria-hidden />
            {claim.flags.map((flag) => (
              <Badge key={flag} tone="info">
                {flagLabel(flag)}
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <ClaimTimeline history={detail.history} />
        </CardContent>
      </Card>
    </div>
  );
};

const CustomerNextStep = ({ detail }: { detail: ClaimDetail }) => {
  const { claim, actions } = detail;
  const respond = useRespondToInfoRequest(claim._id);
  const [message, setMessage] = useState("");
  const openRequest = [...claim.infoRequests].reverse().find((r) => !r.respondedAt);

  if (actions.includes("edit")) {
    return (
      <Card>
        <CardContent className="grid gap-3">
          <p className="text-sm">This claim is a draft. Finish it and submit it when you are ready.</p>
          <Button asChild>
            <Link to={`/claims/${claim._id}/edit`}>
              <Pencil /> Continue claim
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (actions.includes("respond") && openRequest) {
    return (
      <Card className="border-warning/50">
        <CardHeader>
          <CardTitle>We need more information</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="rounded-md bg-warning-soft px-3 py-2 text-sm">{openRequest.message}</p>
          <form
            className="mt-3 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              respond.mutate(message.trim(), { onSuccess: () => setMessage("") });
            }}
          >
            <Field id="reply" label="Your reply" required hint="Upload any files in Evidence before sending.">
              <Textarea id="reply" value={message} onChange={(e) => setMessage(e.target.value)} />
            </Field>
            <Button type="submit" disabled={!message.trim()} loading={respond.isPending}>
              Send reply
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  const text =
    claim.status === "approved"
      ? "Your claim was approved."
      : claim.status === "rejected"
        ? "Your claim was not approved."
        : "Your claim is with our team. We will let you know when anything changes.";
  return (
    <Card>
      <CardContent className="text-sm">
        <p>{text}</p>
        {claim.decision?.reason && <p className="mt-2 text-muted-foreground">“{claim.decision.reason}”</p>}
      </CardContent>
    </Card>
  );
};
