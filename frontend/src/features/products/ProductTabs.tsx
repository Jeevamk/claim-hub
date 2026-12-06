import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ExternalLink, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  CLAIM_CONTEXT_VARIABLES,
  DEFAULT_ELIGIBILITY_RULES,
  DOCUMENT_MIME_TYPES,
  INSURANCE_TYPES,
  type FormSchema,
  type LeafField,
} from "@claimhub/shared";
import { catalogTargets, ConditionEditor, fieldTargets, type ConditionTarget } from "@/components/rules/ConditionEditor";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { keyFromLabel } from "@/features/forms/builder/model";
import type { ProductDocument } from "@/features/claims/types";
import { formatMoney } from "@/lib/utils";
import { useLatestFormSchema, usePublishedForms, usePublishedWorkflows, useUpdateProduct, type EligibilityRule, type Product } from "./api";

const TYPE_NAMES: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" };
const leafFields = (schema: FormSchema | undefined): LeafField[] =>
  schema ? schema.sections.flatMap((s) => s.fields).filter((f): f is LeafField => f.type !== "group") : [];

/** Claim variables plus the answers of the product's form, for eligibility and document conditions. */
const useProductTargets = (product: Product): ConditionTarget[] => {
  const forms = usePublishedForms();
  const form = forms.data?.find((f) => f._id === product.formId);
  const schema = useLatestFormSchema(form);
  return useMemo(() => [...catalogTargets(CLAIM_CONTEXT_VARIABLES), ...fieldTargets(leafFields(schema.data?.schema), "answers.")], [schema.data]);
};

const SaveBar = ({ dirty, saving, onSave, onReset }: { dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void }) => (
  <div className="flex flex-wrap gap-2 border-t border-border pt-4">
    <Button onClick={onSave} disabled={!dirty} loading={saving}>
      Save changes
    </Button>
    {dirty && (
      <Button variant="ghost" onClick={onReset}>
        Discard
      </Button>
    )}
  </div>
);

/* -------------------------------- coverage -------------------------------- */

export const CoverageTab = ({ product }: { product: Product }) => {
  const update = useUpdateProduct(product._id);
  const initial = { name: product.name, description: product.description ?? "", status: product.status, insuranceType: product.insuranceType, ...product.coverage };
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const invalid = draft.deductible >= draft.maxClaimAmount;

  if (!editing) {
    return (
      <div className="grid gap-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Coverage item</TableHead>
              <TableHead>Limit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Maximum claim amount</TableCell>
              <TableCell>{formatMoney(product.coverage.maxClaimAmount, product.coverage.currency)}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Deductible</TableCell>
              <TableCell>{formatMoney(product.coverage.deductible, product.coverage.currency)}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Claim window</TableCell>
              <TableCell>{product.coverage.claimWindowDays} days after the incident</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Currency</TableCell>
              <TableCell>{product.coverage.currency}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        {product.description && <p className="text-sm text-muted-foreground">{product.description}</p>}
        <Button variant="outline" className="justify-self-start" onClick={() => setEditing(true)}>
          Edit coverage
        </Button>
      </div>
    );
  }

  const num = (key: "maxClaimAmount" | "deductible" | "claimWindowDays") => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [key]: Number(e.target.value) });
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="p-name" label="Name">
          <Input id="p-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field id="p-type" label="Insurance type">
          <Select id="p-type" value={draft.insuranceType} onChange={(e) => setDraft({ ...draft, insuranceType: e.target.value as Product["insuranceType"] })}>
            {INSURANCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="p-max" label="Maximum claim amount">
          <Input id="p-max" type="number" min={1} value={draft.maxClaimAmount} onChange={num("maxClaimAmount")} />
        </Field>
        <Field id="p-deductible" label="Deductible" error={invalid ? "Must be lower than the maximum claim amount" : undefined}>
          <Input id="p-deductible" type="number" min={0} value={draft.deductible} onChange={num("deductible")} aria-invalid={invalid} />
        </Field>
        <Field id="p-window" label="Claim window (days)">
          <Input id="p-window" type="number" min={1} value={draft.claimWindowDays} onChange={num("claimWindowDays")} />
        </Field>
        <Field id="p-currency" label="Currency">
          <Input id="p-currency" value={draft.currency} maxLength={3} onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })} />
        </Field>
        <Field id="p-status" label="Status" hint="Archived products stop accepting new claims and policies.">
          <Select id="p-status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Product["status"] })}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>
        </Field>
      </div>
      <Field id="p-description" label="Description">
        <Textarea id="p-description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} rows={2} />
      </Field>
      <SaveBar
        dirty={dirty && !invalid}
        saving={update.isPending}
        onReset={() => {
          setDraft(initial);
          setEditing(false);
        }}
        onSave={() => {
          const { name, description, status, insuranceType, ...coverage } = draft;
          update.mutate({ name, description, status, insuranceType, coverage }, { onSuccess: () => setEditing(false) });
        }}
      />
    </div>
  );
};

/* ------------------------------- eligibility ------------------------------- */

export const EligibilityTab = ({ product }: { product: Product }) => {
  const update = useUpdateProduct(product._id);
  const targets = useProductTargets(product);
  const [rules, setRules] = useState<EligibilityRule[]>(product.eligibilityRules);
  const dirty = JSON.stringify(rules) !== JSON.stringify(product.eligibilityRules);
  const set = (index: number, patch: Partial<EligibilityRule>) => setRules(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Every rule must be true when the claim is submitted. If any fails, the customer sees all failure messages together.</p>
      {rules.map((rule, index) => (
        <div key={rule.key} className="grid gap-2 rounded-md border border-border p-3">
          <div className="flex items-center gap-2">
            <Input value={rule.name} onChange={(e) => set(index, { name: e.target.value })} aria-label="Rule name" className="font-medium" />
            <Button variant="ghost" size="icon-sm" onClick={() => setRules(rules.filter((_, i) => i !== index))} aria-label={`Remove ${rule.name}`}>
              <Trash2 />
            </Button>
          </div>
          <ConditionEditor id={`rule-${rule.key}`} value={rule.expression} onChange={(expression) => expression && set(index, { expression })} targets={targets} emptyText="Add the condition that must hold." />
          <Field id={`rule-${rule.key}-message`} label="Message if it fails">
            <Input id={`rule-${rule.key}-message`} value={rule.message} onChange={(e) => set(index, { message: e.target.value })} />
          </Field>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            setRules([
              ...rules,
              {
                key: keyFromLabel("Custom rule", new Set(rules.map((r) => r.key))),
                name: "New rule",
                expression: { op: "<=", args: [{ var: "claim.amount" }, 10000] },
                message: "This claim does not meet the product's rules",
              },
            ])
          }
        >
          <Plus /> Add rule
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setRules(DEFAULT_ELIGIBILITY_RULES.map((r) => ({ ...r })))}>
          <RotateCcw /> Use the standard rules
        </Button>
      </div>
      <SaveBar dirty={dirty} saving={update.isPending} onReset={() => setRules(product.eligibilityRules)} onSave={() => update.mutate({ eligibilityRules: rules })} />
    </div>
  );
};

/* -------------------------------- documents -------------------------------- */

export const DocumentsTab = ({ product }: { product: Product }) => {
  const update = useUpdateProduct(product._id);
  const targets = useProductTargets(product);
  const [docs, setDocs] = useState<ProductDocument[]>(product.requiredDocuments);
  const dirty = JSON.stringify(docs) !== JSON.stringify(product.requiredDocuments);
  const set = (index: number, patch: Partial<ProductDocument>) =>
    setDocs(
      docs.map((d, i) => {
        if (i !== index) return d;
        const next = { ...d, ...patch };
        if (next.mandatory || next.requiredWhen === undefined) delete next.requiredWhen;
        return next;
      }),
    );

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Documents the customer must upload before submitting. Conditional documents are asked for only when their condition holds.</p>
      {docs.map((doc, index) => (
        <div key={doc.key} className="grid gap-2 rounded-md border border-border p-3">
          <div className="flex items-center gap-2">
            <Input value={doc.label} onChange={(e) => set(index, { label: e.target.value })} aria-label="Document name" className="font-medium" />
            <Button variant="ghost" size="icon-sm" onClick={() => setDocs(docs.filter((_, i) => i !== index))} aria-label={`Remove ${doc.label}`}>
              <Trash2 />
            </Button>
          </div>
          <Input value={doc.description ?? ""} onChange={(e) => set(index, { description: e.target.value || undefined })} placeholder="Help for the customer (optional)" aria-label="Description" />
          <div className="flex flex-wrap gap-4 text-sm">
            {DOCUMENT_MIME_TYPES.map((type) => (
              <label key={type} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={doc.acceptedTypes.includes(type)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...doc.acceptedTypes, type] : doc.acceptedTypes.filter((t) => t !== type);
                    if (next.length) set(index, { acceptedTypes: next });
                  }}
                />
                {TYPE_NAMES[type]}
              </label>
            ))}
          </div>
          <Select
            value={doc.mandatory ? "always" : "when"}
            onChange={(e) => set(index, e.target.value === "always" ? { mandatory: true } : { mandatory: false, requiredWhen: doc.requiredWhen ?? { op: ">", args: [{ var: "claim.amount" }, 5000] } })}
            aria-label="When is it required"
            className="sm:w-64"
          >
            <option value="always">Always required</option>
            <option value="when">Required only when…</option>
          </Select>
          {!doc.mandatory && (
            <ConditionEditor id={`doc-${doc.key}`} value={doc.requiredWhen} onChange={(requiredWhen) => set(index, { requiredWhen })} targets={targets} emptyText="Add the condition." />
          )}
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        onClick={() => setDocs([...docs, { key: keyFromLabel("Document", new Set(docs.map((d) => d.key))), label: "New document", acceptedTypes: ["application/pdf"], mandatory: true }])}
      >
        <Plus /> Add document
      </Button>
      <SaveBar dirty={dirty} saving={update.isPending} onReset={() => setDocs(product.requiredDocuments)} onSave={() => update.mutate({ requiredDocuments: docs })} />
    </div>
  );
};

/* ---------------------------------- form ---------------------------------- */

export const FormTab = ({ product }: { product: Product }) => {
  const update = useUpdateProduct(product._id);
  const forms = usePublishedForms();
  const [formId, setFormId] = useState(product.formId ?? "");
  const [mapping, setMapping] = useState(product.fieldMapping ?? { amount: "", incidentDate: "" });
  const form = forms.data?.find((f) => f._id === formId);
  const schema = useLatestFormSchema(form);
  const fields = leafFields(schema.data?.schema);
  const numbers = fields.filter((f) => f.type === "number");
  const dates = fields.filter((f) => f.type === "date");
  const dirty = formId !== (product.formId ?? "") || JSON.stringify(mapping) !== JSON.stringify(product.fieldMapping ?? { amount: "", incidentDate: "" });
  const complete = !formId || (mapping.amount && mapping.incidentDate);

  if (forms.isPending) return <Skeleton className="h-32" />;
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Customers fill in this form. New claims use its latest published version; existing claims keep theirs. Only published forms can be chosen.
      </p>
      <Field id="p-form" label="Claim form">
        <Select id="p-form" value={formId} onChange={(e) => setFormId(e.target.value)}>
          <option value="">No form (not accepting claims)</option>
          {forms.data?.map((f) => (
            <option key={f._id} value={f._id}>
              {f.name} (v{f.latestVersion})
            </option>
          ))}
        </Select>
      </Field>
      {formId && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="p-map-amount" label="Which field holds the claim amount?" hint="Number fields only">
            <Select id="p-map-amount" value={mapping.amount} onChange={(e) => setMapping({ ...mapping, amount: e.target.value })}>
              <option value="">Choose…</option>
              {numbers.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="p-map-date" label="Which field holds the incident date?" hint="Date fields only">
            <Select id="p-map-date" value={mapping.incidentDate} onChange={(e) => setMapping({ ...mapping, incidentDate: e.target.value })}>
              <option value="">Choose…</option>
              {dates.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {formId && (
        <Link to={`/forms/${formId}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          Open in the form builder <ExternalLink className="size-3.5" />
        </Link>
      )}
      <SaveBar
        dirty={Boolean(dirty && complete)}
        saving={update.isPending}
        onReset={() => {
          setFormId(product.formId ?? "");
          setMapping(product.fieldMapping ?? { amount: "", incidentDate: "" });
        }}
        onSave={() => update.mutate(formId ? { formId, fieldMapping: mapping } : { formId: null, fieldMapping: null })}
      />
    </div>
  );
};

/* -------------------------------- workflow -------------------------------- */

export const WorkflowTab = ({ product }: { product: Product }) => {
  const update = useUpdateProduct(product._id);
  const workflows = usePublishedWorkflows();
  const [workflowId, setWorkflowId] = useState(product.workflowId ?? "");
  const selected = workflows.data?.find((w) => w._id === workflowId);

  if (workflows.isPending) return <Skeleton className="h-32" />;
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Submitted claims follow this workflow's latest published version. Claims already in progress keep theirs.</p>
      <Field id="p-workflow" label="Approval workflow">
        <Select id="p-workflow" value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
          <option value="">No workflow (not accepting claims)</option>
          {workflows.data?.map((w) => (
            <option key={w._id} value={w._id}>
              {w.name} (v{w.latestVersion})
            </option>
          ))}
        </Select>
      </Field>
      {selected?.description && <p className="text-sm">{selected.description}</p>}
      {workflowId && (
        <Link to={`/workflows/${workflowId}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          Open in the workflow builder <ExternalLink className="size-3.5" />
        </Link>
      )}
      <SaveBar
        dirty={workflowId !== (product.workflowId ?? "")}
        saving={update.isPending}
        onReset={() => setWorkflowId(product.workflowId ?? "")}
        onSave={() => update.mutate({ workflowId: workflowId || null })}
      />
    </div>
  );
};
