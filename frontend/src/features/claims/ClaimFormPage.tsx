import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Circle, Cloud, CloudOff, Loader2, Send, Trash2 } from "lucide-react";
import { evaluateExpression, isTruthy, validateSubmission, type FieldError, type FormSchema } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";
import { ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { FormRenderer, inputId, type Answers } from "@/features/forms/FormRenderer";
import { useClaim, useClaimDocuments, useDeleteDraft, useSaveAnswers, useSubmitClaim } from "./api";
import { DraftDocuments, FileFieldUpload } from "./DraftDocuments";
import type { ClaimDetail, ProductDocument } from "./types";

const AUTOSAVE_DELAY = 800;
type SaveState = "saved" | "pending" | "saving" | "blocked" | "error";

const toErrorMap = (errors: FieldError[]) => Object.fromEntries(errors.map((e) => [e.path, e.message]));

/** Product documents that apply to these answers (the server makes the final call at submission). */
export const applicableDocuments = (documents: ProductDocument[], answers: Answers) =>
  documents.filter(
    (doc) => doc.mandatory || (doc.requiredWhen !== undefined && isTruthy(evaluateExpression(doc.requiredWhen, { answers, claim: {}, policy: {}, product: {} }))),
  );

export const ClaimFormPage = () => {
  const { id = "" } = useParams();
  const query = useClaim(id);

  if (query.isPending) return <Skeleton className="h-96" />;
  if (query.isError) return <ErrorAlert message={errorMessage(query.error)} />;
  if (query.data.claim.status !== "draft") return <Navigate to={`/claims/${id}`} replace />;
  if (!query.data.formVersion) return <ErrorAlert message="This claim's form is unavailable." />;
  return <ClaimForm detail={query.data} schema={query.data.formVersion.schema} />;
};

/**
 * Step 2: the dynamic form. Answers are checked in the browser with the shared
 * engine on every change and saved as a draft shortly after typing stops.
 * Submitting re-runs every check on the server.
 */
const ClaimForm = ({ detail, schema }: { detail: ClaimDetail; schema: FormSchema }) => {
  const { claim } = detail;
  const navigate = useNavigate();
  // mutateAsync is stable across renders (the mutation object is not), so autosave depends on it alone
  const { mutateAsync: saveAnswers } = useSaveAnswers(claim._id);
  const submit = useSubmitClaim(claim._id);
  const remove = useDeleteDraft(claim._id);
  const { confirm, dialog } = useConfirm();
  const documents = useClaimDocuments(claim._id);

  const [answers, setAnswers] = useState<Answers>(() => claim.answers ?? {});
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [submitProblem, setSubmitProblem] = useState<{ title: string; items: string[] } | null>(null);
  const savedSnapshot = useRef(JSON.stringify(claim.answers ?? {}));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Same engine and modes as the server: drafts may be incomplete, submission may not
  const draftCheck = useMemo(() => validateSubmission(schema, answers, { mode: "draft" }), [schema, answers]);
  const submitCheck = useMemo(() => validateSubmission(schema, answers, { mode: "submit" }), [schema, answers]);
  const errors = { ...toErrorMap(showAllErrors ? submitCheck.errors : draftCheck.errors), ...serverErrors };

  const persist = useCallback(
    async (next: Answers) => {
      const snapshot = JSON.stringify(next);
      if (snapshot === savedSnapshot.current) {
        setSaveState("saved");
        return true;
      }
      setSaveState("saving");
      try {
        await saveAnswers(next);
        savedSnapshot.current = snapshot;
        setSaveState("saved");
        return true;
      } catch (error) {
        if (error instanceof ApiError) setServerErrors(error.fieldErrors);
        setSaveState("error");
        return false;
      }
    },
    [saveAnswers],
  );

  // Autosave once the answers stop changing and pass the draft checks
  useEffect(() => {
    clearTimeout(timer.current);
    if (JSON.stringify(answers) === savedSnapshot.current) return;
    if (!draftCheck.valid) {
      setSaveState("blocked");
      return;
    }
    setSaveState("pending");
    timer.current = setTimeout(() => void persist(answers), AUTOSAVE_DELAY);
    return () => clearTimeout(timer.current);
  }, [answers, draftCheck.valid, persist]);

  const change = (next: Answers) => {
    setAnswers(next);
    setServerErrors({});
    setSubmitProblem(null);
  };

  const focusFirstError = (paths: string[]) => {
    const target = paths.map((p) => document.getElementById(inputId(p))).find(Boolean);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    target?.focus({ preventScroll: true });
  };

  const requiredDocs = applicableDocuments(claim.productId.requiredDocuments ?? [], answers);
  const uploaded = (documents.data ?? []).filter((d) => d.status !== "rejected");
  const missingDocs = requiredDocs.filter((doc) => !uploaded.some((d) => d.documentKey === doc.key));

  const onSubmit = async () => {
    setShowAllErrors(true);
    setSubmitProblem(null);
    if (!submitCheck.valid) {
      focusFirstError(submitCheck.errors.map((e) => e.path));
      toast.error("Some answers need attention");
      return;
    }
    if (missingDocs.length) {
      setSubmitProblem({ title: "Upload the required documents", items: missingDocs.map((d) => d.label) });
      return;
    }
    clearTimeout(timer.current);
    if (!(await persist(answers))) return;

    try {
      const result = await submit.mutateAsync();
      toast.success(`Claim ${result.claimNumber} submitted`);
      navigate(`/claims/${claim._id}`, { replace: true });
    } catch (error) {
      if (!(error instanceof ApiError)) return setSubmitProblem({ title: errorMessage(error), items: [] });
      const details = Array.isArray(error.details) ? (error.details as Array<Record<string, string>>) : [];
      if (error.code === "VALIDATION_FAILED") {
        setServerErrors(error.fieldErrors);
        focusFirstError(Object.keys(error.fieldErrors));
      }
      // Eligibility failures and missing documents come back as lists to show together
      setSubmitProblem({ title: error.message, items: details.map((d) => d.message ?? d.label).filter(Boolean) });
    }
  };

  const formComplete = submitCheck.valid;
  const docsComplete = missingDocs.length === 0;

  return (
    <>
      <PageHeader
        title={`New claim · ${claim.productId.name}`}
        description={`Policy ${claim.policyId.policyNumber}`}
        actions={<SaveIndicator state={saveState} />}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid min-w-0 content-start gap-4">
          <Card>
            <CardContent>
              <FormRenderer
                schema={schema}
                answers={answers}
                onChange={change}
                errors={errors}
                renderFile={(field, value, onChange) => (
                  <FileFieldUpload claimId={claim._id} field={field} value={value} onChange={onChange} documents={documents.data ?? []} />
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Documents</CardTitle>
            </CardHeader>
            <CardContent>
              <DraftDocuments claimId={claim._id} required={requiredDocs} documents={documents.data ?? []} loading={documents.isPending} />
            </CardContent>
          </Card>
        </div>

        <div className="content-start lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardContent className="grid gap-4">
              <ul className="grid gap-2 text-sm">
                <CheckItem done={formComplete}>Form complete</CheckItem>
                <CheckItem done={docsComplete}>
                  Required documents {requiredDocs.length > 0 && `(${requiredDocs.length - missingDocs.length}/${requiredDocs.length})`}
                </CheckItem>
              </ul>

              {submitProblem && (
                <div role="alert" className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-sm">
                  <p className="flex items-center gap-1.5 font-medium text-danger">
                    <AlertCircle className="size-4" /> {submitProblem.title}
                  </p>
                  {submitProblem.items.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-foreground/80">
                      {submitProblem.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <Button onClick={onSubmit} loading={submit.isPending} size="lg">
                <Send /> Submit claim
              </Button>
              <Button
                variant="ghost"
                className="text-danger hover:bg-danger-soft"
                onClick={() =>
                  confirm({
                    title: "Delete this draft?",
                    description: "Your answers and uploaded files will be removed. This cannot be undone.",
                    confirmLabel: "Delete draft",
                    action: async () => {
                      await remove.mutateAsync();
                      navigate("/my-claims", { replace: true });
                    },
                  })
                }
              >
                <Trash2 /> Delete draft
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
      {dialog}
    </>
  );
};

const CheckItem = ({ done, children }: { done: boolean; children: React.ReactNode }) => (
  <li className={cn("flex items-center gap-2", done ? "text-foreground" : "text-muted-foreground")}>
    {done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <Circle className="size-4" aria-hidden />}
    {children}
    <span className="sr-only">{done ? "(done)" : "(not done)"}</span>
  </li>
);

const SaveIndicator = ({ state }: { state: SaveState }) => {
  const view = {
    saved: { icon: <Cloud className="size-4" />, text: "Draft saved", tone: "text-muted-foreground" },
    pending: { icon: <Cloud className="size-4" />, text: "Unsaved changes", tone: "text-muted-foreground" },
    saving: { icon: <Loader2 className="size-4 animate-spin" />, text: "Saving…", tone: "text-muted-foreground" },
    blocked: { icon: <CloudOff className="size-4" />, text: "Fix highlighted fields to save", tone: "text-warning" },
    error: { icon: <CloudOff className="size-4" />, text: "Could not save", tone: "text-danger" },
  }[state];
  return (
    <p className={cn("flex items-center gap-1.5 text-sm", view.tone)} role="status" aria-live="polite">
      {view.icon}
      {view.text}
    </p>
  );
};
