import { ArrowDown, Plus, Trash2 } from "lucide-react";
import type { Expression, WorkflowDefinition, WorkflowRoute } from "@claimhub/shared";
import { ConditionEditor, type ConditionTarget } from "@/components/rules/ConditionEditor";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { COMPARATORS, parseCondition } from "@/features/forms/builder/expressions";
import { TARGET_LABELS, targetName } from "./model";

/** A condition in words ("Claim amount is greater than 10000"), or "a custom condition". */
export const describeCondition = (expression: Expression | undefined, targets: ConditionTarget[]) => {
  if (expression === undefined) return "always";
  const parsed = parseCondition(expression);
  if (!parsed?.rows.length) return "a custom condition";
  return parsed.rows
    .map((row) => {
      const target = targets.find((t) => t.key === row.field);
      const label = target?.label ?? row.field;
      const comparator = COMPARATORS.find((c) => c.value === row.comparator)?.label ?? row.comparator;
      const value = row.valueField
        ? (targets.find((t) => t.key === row.valueField)?.label ?? row.valueField)
        : (target?.options?.find((o) => o.value === row.value)?.label ?? (typeof row.value === "boolean" ? (row.value ? "yes" : "no") : row.value));
      return row.comparator === "isEmpty" || row.comparator === "notEmpty" ? `${label} ${comparator}` : `${label} ${comparator} ${value}`;
    })
    .join(parsed.join === "and" ? " and " : " or ");
};

/** Where a route can go: any other stage, or an outcome. */
const TargetSelect = ({ definition, selfKey, value, onChange, label }: { definition: WorkflowDefinition; selfKey?: string; value: string; onChange: (to: string) => void; label: string }) => (
  <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    {definition.stages
      .filter((s) => s.key !== selfKey)
      .map((s) => (
        <option key={s.key} value={s.key}>
          Go to “{s.name}”
        </option>
      ))}
    {Object.entries(TARGET_LABELS).map(([key, text]) => (
      <option key={key} value={key}>
        {text}
      </option>
    ))}
    {!definition.stages.some((s) => s.key === value) && !(value in TARGET_LABELS) && <option value={value}>Unknown stage “{value}”</option>}
  </Select>
);

/**
 * Ordered routes: conditional ones are checked top to bottom and the first that
 * matches wins; the last route has no condition, so a claim can never get stuck.
 */
export const RoutesEditor = ({
  idPrefix,
  routes,
  onChange,
  definition,
  selfKey,
  targets,
}: {
  idPrefix: string;
  routes: WorkflowRoute[];
  onChange: (routes: WorkflowRoute[]) => void;
  definition: WorkflowDefinition;
  selfKey?: string;
  targets: ConditionTarget[];
}) => {
  const last = routes.at(-1);
  const hasFallback = last !== undefined && last.when === undefined;
  const conditional = hasFallback ? routes.slice(0, -1) : routes;
  const fallback = hasFallback ? last : { to: "approved" };
  const write = (nextConditional: WorkflowRoute[], nextFallback: WorkflowRoute = fallback) => onChange([...nextConditional, nextFallback]);
  const defaultTarget = definition.stages.find((s) => s.key !== selfKey)?.key ?? "approved";

  return (
    <div className="grid gap-2">
      {conditional.map((route, index) => (
        <div key={index} className="grid gap-2 rounded-md border border-border p-2">
          <div className="flex items-center justify-between">
            <Label>{index === 0 ? "If" : "Else if"}</Label>
            <Button variant="ghost" size="icon-sm" onClick={() => write(conditional.filter((_, i) => i !== index))} aria-label={`Remove route ${index + 1}`}>
              <Trash2 />
            </Button>
          </div>
          <ConditionEditor
            id={`${idPrefix}-when-${index}`}
            value={route.when}
            // Removing the last condition removes the route: an unconditional route belongs in "Otherwise"
            onChange={(when) => write(when === undefined ? conditional.filter((_, i) => i !== index) : conditional.map((r, i) => (i === index ? { ...r, when } : r)))}
            targets={targets}
            emptyText="Add a condition for this route."
          />
          <TargetSelect definition={definition} selfKey={selfKey} value={route.to} label={`Route ${index + 1} destination`} onChange={(to) => write(conditional.map((r, i) => (i === index ? { ...r, to } : r)))} />
          <Input
            value={route.label ?? ""}
            onChange={(e) => write(conditional.map((r, i) => (i === index ? { ...r, label: e.target.value || undefined } : r)))}
            placeholder="Label shown in the timeline (optional)"
            aria-label={`Route ${index + 1} label`}
          />
        </div>
      ))}
      <div className="grid gap-1.5 rounded-md border border-dashed border-input p-2">
        <Label>{conditional.length ? "Otherwise" : "Then"}</Label>
        <TargetSelect definition={definition} selfKey={selfKey} value={fallback.to} label="Default destination" onChange={(to) => write(conditional, { ...fallback, to })} />
      </div>
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => write([...conditional, { when: { op: ">", args: [{ var: "claim.amount" }, 10000] }, to: defaultTarget }])}
      >
        <Plus /> Add conditional route
      </Button>
    </div>
  );
};

/** The workflow drawn top to bottom: submission, each stage, and where each route leads. */
export const FlowView = ({
  definition,
  targets,
  selected,
  issueKeys,
  onSelect,
}: {
  definition: WorkflowDefinition;
  targets: ConditionTarget[];
  selected: string | null;
  issueKeys: Set<string>;
  onSelect: (key: string) => void;
}) => {
  const routeList = (routes: WorkflowRoute[]) => (
    <ul className="mt-2 grid gap-1 text-xs">
      {routes.map((route, i) => (
        <li key={i} className="flex gap-1.5">
          <ArrowDown className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
          <span>
            <span className="text-muted-foreground">{route.when ? `If ${describeCondition(route.when, targets)}` : routes.length > 1 ? "Otherwise" : "Then"}: </span>
            <span className="font-medium">{targetName(definition, route.to)}</span>
          </span>
        </li>
      ))}
    </ul>
  );

  const nodeClass = (key: string) =>
    `w-full rounded-lg border bg-surface p-3 text-left transition-colors hover:border-primary/50 ${selected === key ? "border-primary ring-2 ring-primary/20" : issueKeys.has(key) ? "border-danger/60" : "border-border"}`;

  return (
    <ol className="grid gap-2" aria-label="Workflow steps">
      <li>
        <button type="button" className={nodeClass("entry")} onClick={() => onSelect("entry")} aria-pressed={selected === "entry"}>
          <p className="text-sm font-semibold">Claim submitted</p>
          <p className="text-xs text-muted-foreground">First routing decision</p>
          {routeList(definition.entry)}
        </button>
      </li>
      {definition.stages.map((stage, index) => (
        <li key={stage.key}>
          <button type="button" className={nodeClass(stage.key)} onClick={() => onSelect(stage.key)} aria-pressed={selected === stage.key}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid size-5 place-items-center rounded-full bg-accent text-[11px] font-semibold text-accent-foreground">{index + 1}</span>
              <p className="text-sm font-semibold">{stage.name}</p>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {stage.assigneeRoles.map((r) => (r === "claims_officer" ? "Claims officer" : "Reviewer")).join(" or ")}
              {stage.requiredApprovals > 1 && ` · ${stage.requiredApprovals} approvals needed`}
              {stage.slaHours && ` · SLA ${stage.slaHours}h`}
              {stage.escalation && ` · escalates after ${stage.escalation.afterHours}h`}
              {stage.approveWhen && " · approval condition"}
            </p>
            {routeList(stage.onApprove)}
          </button>
        </li>
      ))}
    </ol>
  );
};
