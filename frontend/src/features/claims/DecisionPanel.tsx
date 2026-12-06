import { useState, type ReactNode } from "react";
import { ArrowUpRight, Check, MessageCircleQuestion, UserPlus, X } from "lucide-react";
import { ROLE_LABELS, type Role } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAssignClaim, useAssignees, useClaimAction, type StaffAction } from "./api";
import type { ClaimDetail } from "./types";

type DialogKind = "approve" | "reject" | "request_info" | "escalate" | null;

const DIALOGS: Record<Exclude<DialogKind, null>, { title: string; description: string; label: string; required: boolean; placeholder: string; confirm: string }> = {
  approve: {
    title: "Approve this stage",
    description: "The workflow moves the claim on, or approves it if this is the last stage.",
    label: "Decision note (optional)",
    required: false,
    placeholder: "Add a note…",
    confirm: "Approve",
  },
  reject: {
    title: "Reject claim",
    description: "The customer is notified with your reason.",
    label: "Reason",
    required: true,
    placeholder: "Explain why the claim cannot be paid",
    confirm: "Reject claim",
  },
  request_info: {
    title: "Request information",
    description: "The claim waits for the customer, then comes back to this stage.",
    label: "What do you need?",
    required: true,
    placeholder: "Please upload a clearer photo of the damage",
    confirm: "Send request",
  },
  escalate: {
    title: "Escalate claim",
    description: "More roles can act on it, and they are notified.",
    label: "Reason (optional)",
    required: false,
    placeholder: "Needs a senior decision",
    confirm: "Escalate",
  },
};

/**
 * Staff decisions on a claim, as in the design's Decision card. The buttons come
 * from the server's `actions` for this user and stage, so nobody is offered a
 * step the workflow would refuse.
 */
export const DecisionPanel = ({ detail, compact = false }: { detail: ClaimDetail; compact?: boolean }) => {
  const { claim, actions, workflow } = detail;
  const act = useClaimAction(claim._id);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [note, setNote] = useState("");

  const has = (action: string) => actions.includes(action as never);
  const decided = claim.status === "approved" || claim.status === "rejected";
  const stage = workflow?.stages.find((s) => s.key === claim.currentStage?.key);

  const open = (kind: DialogKind) => {
    setNote("");
    setDialog(kind);
  };

  const confirm = () => {
    if (!dialog) return;
    const text = note.trim() || undefined;
    const action: StaffAction =
      dialog === "approve"
        ? { type: "approve", note: text }
        : dialog === "reject"
          ? { type: "reject", reason: text }
          : dialog === "request_info"
            ? { type: "request_info", message: text ?? "" }
            : { type: "escalate", reason: text };
    act.mutate(action, { onSuccess: () => setDialog(null) });
  };

  let status: ReactNode = null;
  if (decided) {
    status = (
      <p className="text-sm text-muted-foreground">
        This claim was {claim.status}.{claim.decision?.reason && <span className="mt-1 block text-foreground/80">“{claim.decision.reason}”</span>}
      </p>
    );
  } else if (claim.status === "info_requested") {
    status = <p className="text-sm text-muted-foreground">Waiting for the customer to reply.</p>;
  } else if (!has("approve") && !has("request_info") && stage) {
    status = (
      <p className="text-sm text-muted-foreground">
        Waiting for {stage.assigneeRoles.map((r) => ROLE_LABELS[r as Role]).join(" or ")} in “{stage.name}”.
      </p>
    );
  }

  const config = dialog ? DIALOGS[dialog] : null;
  const approvals = claim.workflow?.approvals.length ?? 0;

  return (
    <div className="grid gap-3">
      {!compact && claim.currentStage && !decided && (
        <div className="text-sm">
          <p className="text-xs text-muted-foreground">Current stage</p>
          <p className="font-medium">{claim.currentStage.name}</p>
          {approvals > 0 && <p className="text-xs text-muted-foreground">{approvals} approval(s) collected so far</p>}
        </div>
      )}

      {status}

      {has("approve") && (
        <Button onClick={() => open("approve")} className="w-full">
          <Check /> Approve
        </Button>
      )}
      {has("request_info") && (
        <Button variant={has("approve") ? "outline" : "primary"} onClick={() => open("request_info")} className="w-full">
          <MessageCircleQuestion /> Request information
        </Button>
      )}
      {has("reject") && (
        <Button variant="danger-outline" onClick={() => open("reject")} className="w-full">
          <X /> Reject
        </Button>
      )}
      {has("escalate") && !compact && (
        <Button variant="ghost" onClick={() => open("escalate")} className="w-full">
          <ArrowUpRight /> Escalate
        </Button>
      )}
      {has("assign") && !compact && <AssignControl claimId={claim._id} currentId={claim.assignedTo?._id} />}

      <Dialog open={Boolean(dialog)} onOpenChange={(isOpen) => !isOpen && setDialog(null)}>
        {config && (
          <DialogContent title={config.title} description={config.description}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                confirm();
              }}
            >
              <Field id="decision-note" label={config.label} required={config.required}>
                <Textarea id="decision-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={config.placeholder} autoFocus />
              </Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={dialog === "reject" ? "danger" : "primary"}
                  disabled={config.required && !note.trim()}
                  loading={act.isPending}
                >
                  {config.confirm}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
};

const AssignControl = ({ claimId, currentId }: { claimId: string; currentId?: string }) => {
  const [editing, setEditing] = useState(false);
  const assignees = useAssignees(claimId, editing);
  const assign = useAssignClaim(claimId);

  if (!editing) {
    return (
      <Button variant="ghost" className="w-full" onClick={() => setEditing(true)}>
        <UserPlus /> {currentId ? "Reassign" : "Assign"}
      </Button>
    );
  }
  return (
    <div className="grid gap-2 rounded-md border border-border p-3">
      <label htmlFor="assignee" className="text-xs font-medium text-muted-foreground">
        Assign to
      </label>
      <Select
        id="assignee"
        defaultValue={currentId ?? ""}
        disabled={assignees.isPending || assign.isPending}
        onChange={(e) => e.target.value && assign.mutate(e.target.value, { onSuccess: () => setEditing(false) })}
      >
        <option value="" disabled>
          {assignees.isPending ? "Loading…" : "Choose a person"}
        </option>
        {assignees.data?.map((person) => (
          <option key={person._id} value={person._id}>
            {person.name} ({ROLE_LABELS[person.role as Role]})
          </option>
        ))}
      </Select>
      <Button variant="link" size="sm" className="justify-self-start" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </div>
  );
};
