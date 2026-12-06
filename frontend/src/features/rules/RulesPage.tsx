import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { CLAIM_CONTEXT_VARIABLES, CLAIM_PRIORITIES, type Expression } from "@claimhub/shared";
import { catalogTargets, ConditionEditor } from "@/components/rules/ConditionEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Label, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { keyFromLabel } from "@/features/forms/builder/model";
import { flagLabel, PRIORITY_LABELS } from "@/features/claims/status";
import { useProducts } from "@/features/products/api";
import { describeCondition } from "@/features/workflows/parts";
import { api, errorMessage } from "@/lib/api";

type RuleAction =
  | { type: "add_flag"; flag: string }
  | { type: "set_priority"; priority: (typeof CLAIM_PRIORITIES)[number] }
  | { type: "require_document"; documentKey: string; documentLabel: string };

interface Rule {
  _id: string;
  name: string;
  description?: string;
  enabled: boolean;
  productIds: string[];
  condition: Expression;
  actions: RuleAction[];
  order: number;
}

type RuleInput = Omit<Rule, "_id">;

const targets = catalogTargets(CLAIM_CONTEXT_VARIABLES);

const describeAction = (action: RuleAction) =>
  action.type === "add_flag"
    ? `Flag “${flagLabel(action.flag)}”`
    : action.type === "set_priority"
      ? `Priority ${PRIORITY_LABELS[action.priority].toLowerCase()}`
      : `Ask for “${action.documentLabel}”`;

/**
 * Business rules run when a claim is submitted. They decide facts (flags,
 * priority, extra documents); workflows then route on those facts.
 */
export const RulesPage = () => {
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: ["rules"], queryFn: () => api.page<Rule>("/business-rules", { limit: 100 }) });
  const products = useProducts();
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const { confirm, dialog } = useConfirm();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["rules"] });

  const toggle = useMutation({
    mutationFn: (rule: Rule) => api.patch(`/business-rules/${rule._id}`, { enabled: !rule.enabled }),
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (rule: Rule) => api.delete(`/business-rules/${rule._id}`),
    onSuccess: () => {
      toast.success("Rule deleted");
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const productName = (id: string) => products.data?.data.find((p) => p._id === id)?.name ?? "Unknown product";
  const list = [...(rules.data?.data ?? [])].sort((a, b) => a.order - b.order);

  return (
    <>
      <PageHeader
        title="Business rules"
        description="Checked in order when a claim is submitted. Use flags in workflow conditions, e.g. send flagged claims to senior approval."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New rule
          </Button>
        }
      />
      {rules.isError && <ErrorAlert message={errorMessage(rules.error)} />}
      {rules.isPending ? (
        <Skeleton className="h-48" />
      ) : !list.length ? (
        <Card>
          <EmptyState icon={<ListChecks />} title="No business rules yet" description="For example: claims over 15,000 get the senior_approval flag and high priority." />
        </Card>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead>When</TableHead>
              <TableHead>Then</TableHead>
              <TableHead>Products</TableHead>
              <TableHead>On</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((rule) => (
              <TableRow key={rule._id} className={rule.enabled ? undefined : "opacity-60"}>
                <TableCell className="tabular-nums text-muted-foreground">{rule.order}</TableCell>
                <TableCell className="max-w-56">
                  <p className="font-medium">{rule.name}</p>
                  {rule.description && <p className="truncate text-xs text-muted-foreground">{rule.description}</p>}
                </TableCell>
                <TableCell className="max-w-64 text-sm">{describeCondition(rule.condition, targets)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {rule.actions.map((action, i) => (
                      <Badge key={i} tone="info">
                        {describeAction(action)}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{rule.productIds.length ? rule.productIds.map(productName).join(", ") : "All products"}</TableCell>
                <TableCell>
                  <input
                    type="checkbox"
                    role="switch"
                    className="size-4 accent-primary"
                    checked={rule.enabled}
                    onChange={() => toggle.mutate(rule)}
                    aria-label={`${rule.enabled ? "Disable" : "Enable"} ${rule.name}`}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon-sm" onClick={() => setEditing(rule)} aria-label={`Edit ${rule.name}`}>
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-danger hover:bg-danger-soft"
                      onClick={() =>
                        confirm({
                          title: `Delete "${rule.name}"?`,
                          description: "Claims submitted from now on are no longer checked by this rule. Claims already submitted keep their flags. To pause it instead, switch it off.",
                          confirmLabel: "Delete rule",
                          action: () => remove.mutateAsync(rule),
                        })
                      }
                      aria-label={`Delete ${rule.name}`}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {editing && (
        <RuleDialog
          rule={editing === "new" ? null : editing}
          nextOrder={(list.at(-1)?.order ?? 0) + 10}
          products={products.data?.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void refresh();
          }}
        />
      )}
      {dialog}
    </>
  );
};

const RuleDialog = ({
  rule,
  nextOrder,
  products,
  onClose,
  onSaved,
}: {
  rule: Rule | null;
  nextOrder: number;
  products: Array<{ _id: string; name: string }>;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [draft, setDraft] = useState<RuleInput>(
    rule ?? {
      name: "",
      description: "",
      enabled: true,
      productIds: [],
      condition: { op: ">", args: [{ var: "claim.amount" }, 15000] },
      actions: [{ type: "add_flag", flag: "senior_approval" }],
      order: nextOrder,
    },
  );
  const save = useMutation({
    mutationFn: (input: RuleInput) => (rule ? api.patch(`/business-rules/${rule._id}`, input) : api.post("/business-rules", input)),
    onSuccess: () => {
      toast.success("Rule saved");
      onSaved();
    },
  });
  const setAction = (index: number, action: RuleAction) => setDraft({ ...draft, actions: draft.actions.map((a, i) => (i === index ? action : a)) });
  const valid = draft.name.trim().length >= 2 && draft.actions.length > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={rule ? "Edit rule" : "New rule"} className="sm:max-w-2xl">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ ...draft, name: draft.name.trim(), description: draft.description?.trim() || undefined });
          }}
        >
          {save.isError && <ErrorAlert message={errorMessage(save.error)} />}
          <div className="grid gap-3 sm:grid-cols-[1fr_100px]">
            <Field id="rule-name" label="Name" required>
              <Input id="rule-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoFocus />
            </Field>
            <Field id="rule-order" label="Order">
              <Input id="rule-order" type="number" min={0} value={draft.order} onChange={(e) => setDraft({ ...draft, order: Number(e.target.value) })} />
            </Field>
          </div>
          <Field id="rule-description" label="Description">
            <Textarea id="rule-description" value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} rows={2} />
          </Field>

          <div className="grid gap-2">
            <Label>When</Label>
            <ConditionEditor id="rule-condition" value={draft.condition} onChange={(condition) => condition && setDraft({ ...draft, condition })} targets={targets} emptyText="Add a condition." />
          </div>

          <div className="grid gap-2">
            <Label>Then</Label>
            {draft.actions.map((action, index) => (
              <div key={index} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[200px_1fr_auto]">
                <Select
                  value={action.type}
                  aria-label="Action"
                  onChange={(e) => {
                    const type = e.target.value as RuleAction["type"];
                    setAction(index, type === "add_flag" ? { type, flag: "senior_approval" } : type === "set_priority" ? { type, priority: "high" } : { type, documentKey: "extraDocument", documentLabel: "Extra document" });
                  }}
                >
                  <option value="add_flag">Add a flag</option>
                  <option value="set_priority">Set priority</option>
                  <option value="require_document">Ask for a document</option>
                </Select>
                {action.type === "add_flag" && (
                  <Input value={action.flag} onChange={(e) => setAction(index, { ...action, flag: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} aria-label="Flag" placeholder="senior_approval" />
                )}
                {action.type === "set_priority" && (
                  <Select value={action.priority} onChange={(e) => setAction(index, { ...action, priority: e.target.value as RuleAction & { type: "set_priority" } extends { priority: infer P } ? P : never })} aria-label="Priority">
                    {CLAIM_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_LABELS[p]}
                      </option>
                    ))}
                  </Select>
                )}
                {action.type === "require_document" && (
                  <Input
                    value={action.documentLabel}
                    onChange={(e) => setAction(index, { ...action, documentLabel: e.target.value, documentKey: keyFromLabel(e.target.value || "document", new Set()) })}
                    aria-label="Document name"
                  />
                )}
                <Button variant="ghost" size="icon-sm" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })} aria-label="Remove action">
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "set_priority", priority: "high" }] })}>
              <Plus /> Add action
            </Button>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Applies to</legend>
            <div className="flex flex-wrap gap-4">
              {products.map((product) => (
                <label key={product._id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={draft.productIds.includes(product._id)}
                    onChange={(e) =>
                      setDraft({ ...draft, productIds: e.target.checked ? [...draft.productIds, product._id] : draft.productIds.filter((id) => id !== product._id) })
                    }
                  />
                  {product.name}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">None ticked = every product.</p>
          </fieldset>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid} loading={save.isPending}>
              Save rule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
