import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { ArrowLeft, ChevronDown, ChevronUp, FlaskConical, History, Plus, Redo2, Save, Send, Trash2, Undo2 } from "lucide-react";
import {
  analyzeWorkflow,
  CLAIM_PRIORITIES,
  fieldKeySchema,
  INSURANCE_TYPES,
  simulateWorkflow,
  WORKFLOW_CONTEXT_VARIABLES,
  WORKFLOW_ROLES,
  type WorkflowDefinition,
  type WorkflowStage,
} from "@claimhub/shared";
import { catalogTargets, ConditionEditor, type ConditionTarget } from "@/components/rules/ConditionEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Label, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { IssueBar, PublishDialog, VersionsDialog } from "@/components/versioning/VersioningParts";
import { useHistory } from "@/features/forms/builder/useHistory";
import { ApiError, errorMessage } from "@/lib/api";
import { useAnswerTargets, useSaveWorkflowDraft, usePublishWorkflow, useWorkflowRecord, useWorkflowVersions, type WorkflowRecord } from "./api";
import { addStage, issueTarget, moveStage, removeStage, renameStage, targetName, updateStage } from "./model";
import { FlowView, RoutesEditor } from "./parts";

const ROLE_NAMES: Record<string, string> = { claims_officer: "Claims officer", reviewer: "Reviewer" };
const CATALOG_TARGETS = catalogTargets(WORKFLOW_CONTEXT_VARIABLES);

export const WorkflowBuilderPage = () => {
  const { id = "" } = useParams();
  const query = useWorkflowRecord(id);
  if (query.isPending) return <Skeleton className="h-[70vh]" />;
  if (query.isError) return <ErrorAlert message={errorMessage(query.error)} />;
  return <Builder key={query.data.workflow._id} record={query.data.workflow} onReload={() => query.refetch()} />;
};

/**
 * Approval workflow editor: the flow on the left, the selected stage's
 * settings on the right, and a simulator that runs a sample claim through the
 * draft with the same engine the server uses.
 */
const Builder = ({ record, onReload }: { record: WorkflowRecord; onReload: () => void }) => {
  const history = useHistory<WorkflowDefinition>(record.draft.definition);
  const definition = history.value;
  const [selected, setSelected] = useState<string | null>(definition.stages[0]?.key ?? "entry");
  const [revision, setRevision] = useState(record.draft.revision);
  const [published, setPublished] = useState({ revision: record.publishedRevision, version: record.latestVersion });
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(record.draft.definition));
  const [conflict, setConflict] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const save = useSaveWorkflowDraft(record._id);
  const publish = usePublishWorkflow(record._id);
  // Claim variables plus the answers of the forms whose products use this workflow,
  // so routes can depend on submitted information ("incident type is theft")
  const answerTargets = useAnswerTargets(record._id);
  const targets = useMemo(() => [...CATALOG_TARGETS, ...answerTargets], [answerTargets]);
  const versions = useWorkflowVersions(record._id, versionsOpen);

  const dirty = JSON.stringify(definition) !== savedSnapshot;
  const analysis = useMemo(() => analyzeWorkflow(definition), [definition]);
  const issueKeys = useMemo(() => new Set(analysis.issues.map((i) => issueTarget(definition, i)).filter((k): k is string => Boolean(k))), [analysis, definition]);
  const unpublished = revision !== published.revision;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const doSave = async () => {
    try {
      const result = await save.mutateAsync({ definition, revision });
      setRevision(result.workflow.draft.revision);
      setSavedSnapshot(JSON.stringify(definition));
      toast.success(result.issues.length ? `Draft saved with ${result.issues.length} problem(s) to fix before publishing` : "Draft saved");
    } catch (error) {
      if (error instanceof ApiError && error.code === "REVISION_CONFLICT") setConflict(true);
      else toast.error(errorMessage(error));
    }
  };

  const stage = definition.stages.find((s) => s.key === selected);
  const set = (patch: Partial<WorkflowStage>) => stage && history.set(updateStage(definition, stage.key, patch));

  return (
    <>
      <div className="mb-4 grid gap-3">
        <Link to="/workflows" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Workflows
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-1 text-lg font-semibold tracking-tight sm:text-xl">{record.name}</h1>
          {published.version > 0 ? <Badge tone="primary">Published v{published.version}</Badge> : <Badge>Never published</Badge>}
          {dirty ? <Badge tone="warning">Unsaved changes</Badge> : unpublished && <Badge tone="info">Draft differs from v{published.version}</Badge>}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="icon-sm" onClick={history.undo} disabled={!history.canUndo} aria-label="Undo">
              <Undo2 />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={history.redo} disabled={!history.canRedo} aria-label="Redo">
              <Redo2 />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setVersionsOpen(true)}>
              <History /> Versions
            </Button>
            <Button variant="outline" size="sm" onClick={doSave} disabled={!dirty} loading={save.isPending}>
              <Save /> Save draft
            </Button>
            <Button size="sm" onClick={() => setPublishOpen(true)} disabled={dirty || !unpublished || !analysis.valid} title={dirty ? "Save the draft first" : undefined}>
              <Send /> Publish
            </Button>
          </div>
        </div>
        <IssueBar issues={analysis.issues.map((issue) => ({ message: issue.message, target: issueTarget(definition, issue) ?? undefined }))} onSelect={(key) => key && setSelected(key)} />
      </div>

      {conflict && (
        <div className="mb-4">
          <ErrorAlert
            title="Someone else changed this workflow"
            message="Your edits were not saved. Reload to get the latest draft (your unsaved edits will be lost)."
            action={
              <Button size="sm" variant="outline" onClick={onReload}>
                Reload
              </Button>
            }
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="grid content-start gap-3">
          <FlowView definition={definition} targets={targets} selected={selected} issueKeys={issueKeys} onSelect={setSelected} />
          <Button
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              const result = addStage(definition);
              history.set(result.definition);
              setSelected(result.key);
            }}
          >
            <Plus /> Add stage
          </Button>
          <Simulator definition={definition} valid={analysis.valid} />
        </div>

        <Card className="self-start lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <CardContent>
            {selected === "entry" ? (
              <div className="grid gap-3">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">When a claim is submitted</p>
                <p className="text-sm text-muted-foreground">Choose the first stage. Routes are checked in order; small claims can even be approved straight away.</p>
                <RoutesEditor idPrefix="entry" routes={definition.entry} onChange={(entry) => history.set({ ...definition, entry })} definition={definition} targets={targets} />
              </div>
            ) : stage ? (
              <StageSettings
                key={stage.key}
                targets={targets}
                definition={definition}
                stage={stage}
                issues={analysis.issues.filter((i) => issueTarget(definition, i) === stage.key).map((i) => i.message)}
                set={set}
                onRename={(key) => {
                  history.set(renameStage(definition, stage.key, key));
                  setSelected(key);
                }}
                onMove={(delta) => history.set(moveStage(definition, stage.key, delta))}
                onRemove={
                  definition.stages.length > 1
                    ? () => {
                        history.set(removeStage(definition, stage.key));
                        setSelected("entry");
                      }
                    : undefined
                }
              />
            ) : (
              <EmptyState title="Select a step" description="Click a stage on the left to edit it." className="py-8" />
            )}
          </CardContent>
        </Card>
      </div>

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        loading={publish.isPending}
        nextVersion={published.version + 1}
        description="Claims submitted from now on follow this version. Claims already in progress keep the version they started with."
        onPublish={(changeNote) =>
          publish.mutate(
            { revision, changeNote: changeNote || undefined },
            {
              onSuccess: (version) => {
                setPublished({ revision, version: version.version });
                setPublishOpen(false);
                toast.success(`Version ${version.version} published`);
              },
              onError: (error) => toast.error(errorMessage(error)),
            },
          )
        }
      />
      <VersionsDialog open={versionsOpen} onOpenChange={setVersionsOpen} versions={versions.data} loading={versions.isPending} />
    </>
  );
};

const StageSettings = ({
  targets,
  definition,
  stage,
  issues,
  set,
  onRename,
  onMove,
  onRemove,
}: {
  targets: ConditionTarget[];
  definition: WorkflowDefinition;
  stage: WorkflowStage;
  issues: string[];
  set: (patch: Partial<WorkflowStage>) => void;
  onRename: (key: string) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove?: () => void;
}) => {
  const [keyText, setKeyText] = useState(stage.key);
  const keyError = !fieldKeySchema.safeParse(keyText).success
    ? "Start with a letter; letters, numbers and _ only"
    : ["approved", "rejected"].includes(keyText)
      ? "This name is reserved"
      : keyText !== stage.key && definition.stages.some((s) => s.key === keyText)
        ? "Another stage uses this key"
        : undefined;
  const toggleRole = (role: (typeof WORKFLOW_ROLES)[number], on: boolean) =>
    set({ assigneeRoles: on ? [...new Set([...stage.assigneeRoles, role])] : stage.assigneeRoles.filter((r) => r !== role) });

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Stage</p>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon-sm" onClick={() => onMove(-1)} aria-label="Move stage up">
            <ChevronUp />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => onMove(1)} aria-label="Move stage down">
            <ChevronDown />
          </Button>
          {onRemove && (
            <Button variant="ghost" size="icon-sm" className="text-danger hover:bg-danger-soft" onClick={onRemove} aria-label="Delete stage">
              <Trash2 />
            </Button>
          )}
        </div>
      </div>

      {issues.length > 0 && (
        <ul role="alert" className="grid gap-1 rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="stage-name" label="Name">
          <Input id="stage-name" value={stage.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field id="stage-key" label="Key" error={keyError}>
          <Input id="stage-key" value={keyText} onChange={(e) => setKeyText(e.target.value)} onBlur={() => !keyError && keyText !== stage.key && onRename(keyText)} className="font-mono text-xs" />
        </Field>
      </div>
      <Field id="stage-description" label="Instructions for staff">
        <Textarea id="stage-description" value={stage.description ?? ""} onChange={(e) => set({ description: e.target.value || undefined })} rows={2} />
      </Field>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">Who works on this stage</legend>
        <div className="flex flex-wrap gap-4">
          {WORKFLOW_ROLES.map((role) => (
            <label key={role} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={stage.assigneeRoles.includes(role)} onChange={(e) => toggleRole(role, e.target.checked)} />
              {ROLE_NAMES[role]}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Organization admins never approve claims, so they cannot be assigned.</p>
      </fieldset>

      <Field id="stage-approvals" label="Approvals needed" hint="More than one = parallel approval by different people.">
        <Select id="stage-approvals" value={stage.requiredApprovals} onChange={(e) => set({ requiredApprovals: Number(e.target.value) })} className="w-40">
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? "person" : "people"}
            </option>
          ))}
        </Select>
      </Field>

      <div className="grid gap-2">
        <Label>Approval condition</Label>
        <ConditionEditor
          id="stage-approve-when"
          value={stage.approveWhen?.condition}
          onChange={(condition) => set({ approveWhen: condition ? { condition, message: stage.approveWhen?.message ?? "This claim cannot be approved yet" } : undefined })}
          targets={targets}
          emptyText="Anyone in the stage may approve at any time."
        />
        {stage.approveWhen && (
          <Field id="stage-approve-message" label="Message when it is not met">
            <Input id="stage-approve-message" value={stage.approveWhen.message} onChange={(e) => set({ approveWhen: { ...stage.approveWhen!, message: e.target.value } })} />
          </Field>
        )}
      </div>

      <div className="grid gap-2">
        <Label>When approved</Label>
        <RoutesEditor idPrefix={`stage-${stage.key}`} routes={stage.onApprove} onChange={(onApprove) => set({ onApprove })} definition={definition} selfKey={stage.key} targets={targets} />
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">Rejection and information requests</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={stage.rejection.allowed} onChange={(e) => set({ rejection: { ...stage.rejection, allowed: e.target.checked } })} />
          Can reject the claim here
        </label>
        <label className="flex items-center gap-2 pl-6 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={stage.rejection.requireReason}
            disabled={!stage.rejection.allowed}
            onChange={(e) => set({ rejection: { ...stage.rejection, requireReason: e.target.checked } })}
          />
          A reason is required
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={stage.canRequestInfo} onChange={(e) => set({ canRequestInfo: e.target.checked })} />
          Can ask the customer for more information
        </label>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1 text-xs font-medium text-muted-foreground sm:col-span-2">Time limits</legend>
        <Field id="stage-sla" label="SLA target (hours)">
          <Input id="stage-sla" type="number" min={1} value={stage.slaHours ?? ""} onChange={(e) => set({ slaHours: e.target.value ? Number(e.target.value) : undefined })} placeholder="No target" />
        </Field>
        <Field id="stage-escalate" label="Escalate after (hours)">
          <Input
            id="stage-escalate"
            type="number"
            min={1}
            value={stage.escalation?.afterHours ?? ""}
            onChange={(e) =>
              set({ escalation: e.target.value ? { afterHours: Number(e.target.value), toRoles: stage.escalation?.toRoles ?? ["reviewer"] } : undefined })
            }
            placeholder="Never"
          />
        </Field>
        {stage.escalation && (
          <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
            <span className="text-xs text-muted-foreground">Then also let</span>
            {WORKFLOW_ROLES.map((role) => (
              <label key={role} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={stage.escalation!.toRoles.includes(role)}
                  onChange={(e) =>
                    set({
                      escalation: {
                        ...stage.escalation!,
                        toRoles: e.target.checked ? [...new Set([...stage.escalation!.toRoles, role])] : stage.escalation!.toRoles.filter((r) => r !== role),
                      },
                    })
                  }
                />
                {ROLE_NAMES[role]}
              </label>
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
};

/** Runs a sample claim through the draft with the shared engine: no server round trip, same result. */
const Simulator = ({ definition, valid }: { definition: WorkflowDefinition; valid: boolean }) => {
  const [amount, setAmount] = useState(5000);
  const [type, setType] = useState<string>("vehicle");
  const [priority, setPriority] = useState("normal");
  const [flags, setFlags] = useState("");
  const [verified, setVerified] = useState(true);

  const result = useMemo(() => {
    if (!valid) return null;
    const context = {
      claim: {
        amount,
        priority,
        flags: flags.split(",").map((f) => f.trim()).filter(Boolean),
        allDocumentsVerified: verified,
        documentsPending: verified ? 0 : 1,
        incidentDate: null,
        filedDate: new Date().toISOString().slice(0, 10),
        daysSinceIncident: 3,
      },
      product: { insuranceType: type },
      policy: { status: "active" },
      answers: {},
    };
    try {
      return simulateWorkflow(definition, context);
    } catch {
      return null;
    }
  }, [definition, valid, amount, type, priority, flags, verified]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="size-4" /> Try a claim
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="sim-amount" label="Claim amount">
            <Input id="sim-amount" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          </Field>
          <Field id="sim-type" label="Insurance type">
            <Select id="sim-type" value={type} onChange={(e) => setType(e.target.value)}>
              {INSURANCE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="sim-priority" label="Priority">
            <Select id="sim-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {CLAIM_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="sim-flags" label="Flags (comma separated)">
            <Input id="sim-flags" value={flags} onChange={(e) => setFlags(e.target.value)} placeholder="senior_approval" />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          All documents verified
        </label>
        {!valid ? (
          <p className="text-sm text-muted-foreground">Fix the problems above to try the workflow.</p>
        ) : result ? (
          <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Simulated path">
            <li className="text-muted-foreground">Submitted →</li>
            {result.steps.map((step) => (
              <li key={step.stageKey}>
                <Badge tone="primary">{step.stageName}</Badge> →
              </li>
            ))}
            <li>
              <Badge tone={result.outcome === "approved" ? "success" : "danger"}>{targetName(definition, result.outcome)}</Badge>
            </li>
          </ol>
        ) : null}
        <p className="text-xs text-muted-foreground">Shows the path if every stage approves. Approval conditions and rejections are checked when real staff act.</p>
      </CardContent>
    </Card>
  );
};
