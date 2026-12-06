import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, History, PencilRuler, Redo2, Save, Send, Undo2 } from "lucide-react";
import { analyzeFormSchema, validateSubmission, type FieldType, type FormSchema } from "@claimhub/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ApiError, errorMessage } from "@/lib/api";
import { cn, formatDateTime } from "@/lib/utils";
import { FormRenderer, type Answers } from "../FormRenderer";
import { useFormRecord, useFormVersions, usePublishForm, useSaveFormDraft, type FormRecord } from "../api";
import { Canvas, Palette, type Selection } from "./Canvas";
import { FieldSettings, SectionSettings } from "./FieldSettings";
import {
  addChildField,
  allKeys,
  createField,
  createSection,
  duplicateField,
  FIELD_TYPE_LABELS,
  getField,
  insertField,
  issueTargets,
  locateField,
  moveField,
  moveSection,
  nudgeField,
  removeField,
  removeSection,
  renameKey,
  setFieldProp,
  updateSection,
} from "./model";
import { useHistory } from "./useHistory";

export const FormBuilderPage = () => {
  const { id = "" } = useParams();
  const query = useFormRecord(id);
  if (query.isPending) return <Skeleton className="h-[70vh]" />;
  if (query.isError) return <ErrorAlert message={errorMessage(query.error)} />;
  return <Builder key={query.data.form._id} record={query.data.form} onReload={() => query.refetch()} />;
};

/**
 * The drag-and-drop form builder. Edits stay local (with undo) until saved as
 * the draft; publishing turns the saved draft into a new immutable version.
 * The shared analyzer runs on every change, so problems such as circular
 * calculations show on the right field before anything reaches the server.
 */
const Builder = ({ record, onReload }: { record: FormRecord; onReload: () => void }) => {
  const history = useHistory<FormSchema>(record.draft.schema);
  const schema = history.value;
  const [selection, setSelection] = useState<Selection>(null);
  const [revision, setRevision] = useState(record.draft.revision);
  const [published, setPublished] = useState({ revision: record.publishedRevision, version: record.latestVersion });
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(record.draft.schema));
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [conflict, setConflict] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [dragLabel, setDragLabel] = useState<string | null>(null);

  const save = useSaveFormDraft(record._id);
  const publish = usePublishForm(record._id);

  const dirty = JSON.stringify(schema) !== savedSnapshot;
  const analysis = useMemo(() => analyzeFormSchema(schema), [schema]);
  const issueKeys = useMemo(() => new Set(analysis.issues.flatMap((issue) => issueTargets(schema, issue))), [analysis, schema]);
  const issuesFor = (key: string) => analysis.issues.filter((issue) => issueTargets(schema, issue).includes(key)).map((i) => i.message);
  const unpublished = revision !== published.revision;

  // Warn before leaving with unsaved edits
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const doSave = async () => {
    try {
      const result = await save.mutateAsync({ schema, revision });
      setRevision(result.form.draft.revision);
      setSavedSnapshot(JSON.stringify(schema));
      toast.success(result.issues.length ? `Draft saved with ${result.issues.length} problem(s) to fix before publishing` : "Draft saved");
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === "REVISION_CONFLICT") setConflict(true);
      else toast.error(errorMessage(error));
      return false;
    }
  };

  // Ctrl/Cmd+S saves, Ctrl/Cmd+Z undoes
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const typing = event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName);
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty && !save.isPending) void doSave();
      } else if (mod && event.key.toLowerCase() === "z" && !typing) {
        event.preventDefault();
        if (event.shiftKey) history.redo();
        else history.undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* -------------------------------- editing -------------------------------- */

  const targetSection = () => {
    if (selection?.kind === "section") return selection.key;
    if (selection?.kind === "field") {
      const at = locateField(schema, selection.key);
      if (at) return schema.sections[at.sectionIndex].key;
    }
    return schema.sections.at(-1)?.key;
  };

  const addField = (type: FieldType, sectionKey = targetSection(), index?: number) => {
    let next = schema;
    let section = sectionKey;
    if (!section) {
      const created = createSection(allKeys(schema));
      next = { ...schema, sections: [...schema.sections, created] };
      section = created.key;
    }
    const field = createField(type, allKeys(next));
    history.set(insertField(next, section, field, index));
    setSelection({ kind: "field", key: field.key });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), // a click still selects or adds
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { from: string; type?: FieldType; key?: string };
    setDragLabel(data.from === "palette" ? FIELD_TYPE_LABELS[data.type!] : (getField(schema, data.key!)?.label ?? null));
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragLabel(null);
    if (!over) return;
    const from = active.data.current as { from: string; type?: FieldType; key?: string };
    const to = over.data.current as { from: string; key?: string; sectionKey?: string } | undefined;
    if (!to) return;

    // Where it lands: before the field it is dropped on, or at the end of a section
    let sectionKey: string;
    let index: number;
    if (to.from === "canvas" && to.key) {
      const at = locateField(schema, to.key);
      if (!at) return;
      sectionKey = schema.sections[at.sectionIndex].key;
      index = at.fieldIndex;
    } else if (to.from === "section" && to.sectionKey) {
      sectionKey = to.sectionKey;
      index = schema.sections.find((s) => s.key === to.sectionKey)!.fields.length;
    } else return;

    if (from.from === "palette" && from.type) return addField(from.type, sectionKey, index);
    if (from.from === "canvas" && from.key && from.key !== to.key) {
      const at = locateField(schema, from.key)!;
      const sameSection = schema.sections[at.sectionIndex].key === sectionKey;
      // Same as arrayMove: take the field out, then insert it at the target's position.
      // Dropping on its own section's empty space means "last", one shorter once it is taken out.
      const adjusted = sameSection && to.from === "section" ? index - 1 : index;
      history.set(moveField(schema, from.key, sectionKey, adjusted));
    }
  };

  const selectedField = selection?.kind === "field" ? getField(schema, selection.key) : null;
  const selectedSection = selection?.kind === "section" ? schema.sections.find((s) => s.key === selection.key) : null;

  return (
    <>
      {/* ------------------------------ header ------------------------------ */}
      <div className="mb-4 grid gap-3">
        <Link to="/forms" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Forms
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-1 text-lg font-semibold tracking-tight sm:text-xl">{record.name}</h1>
          {published.version > 0 ? <Badge tone="primary">Published v{published.version}</Badge> : <Badge>Never published</Badge>}
          {dirty ? <Badge tone="warning">Unsaved changes</Badge> : unpublished && <Badge tone="info">Draft differs from v{published.version}</Badge>}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="icon-sm" onClick={history.undo} disabled={!history.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
              <Undo2 />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={history.redo} disabled={!history.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
              <Redo2 />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setVersionsOpen(true)}>
              <History /> Versions
            </Button>
            <Button variant="outline" size="sm" onClick={doSave} disabled={!dirty} loading={save.isPending} title="Save draft (Ctrl+S)">
              <Save /> Save draft
            </Button>
            <Button
              size="sm"
              onClick={() => setPublishOpen(true)}
              disabled={dirty || !unpublished || !analysis.valid}
              title={dirty ? "Save the draft first" : !analysis.valid ? "Fix the problems first" : !unpublished ? "No changes since the last version" : undefined}
            >
              <Send /> Publish
            </Button>
          </div>
        </div>
        <IssueBar issues={analysis.issues.map((issue) => ({ message: issue.message, target: issueTargets(schema, issue)[0] }))} onSelect={(key) => key && setSelection(schema.sections.some((s) => s.key === key) ? { kind: "section", key } : { kind: "field", key })} />
      </div>

      {conflict && (
        <div className="mb-4">
          <ErrorAlert
            title="Someone else changed this form"
            message="Your edits were not saved, so nobody's work was overwritten. Reload to get the latest draft (your unsaved edits will be lost)."
            action={
              <Button size="sm" variant="outline" onClick={onReload}>
                Reload
              </Button>
            }
          />
        </div>
      )}

      {/* ------------------------------- body ------------------------------- */}
      <div className="mb-3 inline-flex rounded-md border border-border p-0.5" role="tablist" aria-label="Builder mode">
        {(["edit", "preview"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={cn("flex items-center gap-1.5 rounded px-3 py-1.5 text-sm", mode === m ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {m === "edit" ? <PencilRuler className="size-4" /> : <Eye className="size-4" />}
            {m === "edit" ? "Build" : "Preview"}
          </button>
        ))}
      </div>

      {mode === "preview" ? (
        <Preview schema={schema} />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragLabel(null)}>
          <div className="grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)_320px]">
            <aside className="hidden lg:block">
              <div className="sticky top-20">
                <Palette onAdd={(type) => addField(type)} />
              </div>
            </aside>

            <div className="min-w-0">
              {/* Phones and tablets: no room for the palette column */}
              <Select value="" onChange={(e) => e.target.value && addField(e.target.value as FieldType)} aria-label="Add a field" className="mb-3 lg:hidden">
                <option value="">+ Add a field…</option>
                {Object.entries(FIELD_TYPE_LABELS).map(([type, label]) => (
                  <option key={type} value={type}>
                    {label}
                  </option>
                ))}
              </Select>
              <Canvas
                schema={schema}
                selection={selection}
                issueKeys={issueKeys}
                onSelect={setSelection}
                onNudgeField={(key, delta) => history.set(nudgeField(schema, key, delta))}
                onMoveSection={(key, delta) => history.set(moveSection(schema, key, delta))}
                onAddSection={() => {
                  const section = createSection(allKeys(schema));
                  history.set({ ...schema, sections: [...schema.sections, section] });
                  setSelection({ kind: "section", key: section.key });
                }}
                onAddChild={(groupKey, type) => history.set(addChildField(schema, groupKey, type))}
              />
            </div>

            <aside className="min-w-0">
              <Card className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
                <CardContent>
                  {selectedField ? (
                    <FieldSettings
                      key={selectedField.key}
                      schema={schema}
                      field={selectedField}
                      issues={issuesFor(selectedField.key)}
                      onProp={(prop, value) => history.set(setFieldProp(schema, selectedField.key, prop, value))}
                      onRename={(key) => {
                        history.set(renameKey(schema, selectedField.key, key));
                        setSelection({ kind: "field", key });
                      }}
                      onRemove={() => {
                        history.set(removeField(schema, selectedField.key));
                        setSelection(null);
                      }}
                      onDuplicate={locateField(schema, selectedField.key)?.childIndex === undefined ? () => history.set(duplicateField(schema, selectedField.key)) : undefined}
                    />
                  ) : selectedSection ? (
                    <SectionSettings
                      key={selectedSection.key}
                      schema={schema}
                      section={selectedSection}
                      onChange={(patch) => history.set(updateSection(schema, selectedSection.key, patch))}
                      onRemove={
                        schema.sections.length > 1
                          ? () => {
                              history.set(removeSection(schema, selectedSection.key));
                              setSelection(null);
                            }
                          : undefined
                      }
                    />
                  ) : (
                    <EmptyState title="Nothing selected" description="Select a field or section to edit it, or drag a field from the left." className="py-8" />
                  )}
                </CardContent>
              </Card>
            </aside>
          </div>

          <DragOverlay dropAnimation={null}>
            {dragLabel && <div className="rounded-md border border-primary bg-surface px-3 py-2 text-sm font-medium shadow-lg">{dragLabel}</div>}
          </DragOverlay>
        </DndContext>
      )}

      <PublishDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        loading={publish.isPending}
        nextVersion={published.version + 1}
        onPublish={(changeNote) =>
          publish.mutate(
            { revision, changeNote: changeNote || undefined },
            {
              onSuccess: (version) => {
                setPublished({ revision, version: version.version });
                setPublishOpen(false);
                toast.success(`Version ${version.version} published. New claims use it; existing claims keep theirs.`);
              },
              onError: (error) => toast.error(errorMessage(error)),
            },
          )
        }
      />
      <VersionsDialog formId={record._id} open={versionsOpen} onOpenChange={setVersionsOpen} />
    </>
  );
};

/** All current problems in one line; each one jumps to its field. */
const IssueBar = ({ issues, onSelect }: { issues: Array<{ message: string; target?: string }>; onSelect: (key?: string) => void }) => {
  if (!issues.length) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-success">
        <CheckCircle2 className="size-4" /> No problems found
      </p>
    );
  }
  return (
    <details className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-sm" open={issues.length <= 3}>
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-danger">
        <AlertTriangle className="size-4" /> {issues.length} problem{issues.length === 1 ? "" : "s"} to fix before publishing
      </summary>
      <ul className="mt-2 grid gap-1">
        {issues.map((issue, i) => (
          <li key={i}>
            <button type="button" onClick={() => onSelect(issue.target)} className="text-left text-foreground/90 hover:underline">
              {issue.message}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
};

/** The form exactly as customers will see it, with the same validation. */
const Preview = ({ schema }: { schema: FormSchema }) => {
  const [answers, setAnswers] = useState<Answers>({});
  const [checked, setChecked] = useState(false);
  const analysis = useMemo(() => analyzeFormSchema(schema), [schema]);
  const errors = checked && analysis.valid ? Object.fromEntries(validateSubmission(schema, answers).errors.map((e) => [e.path, e.message])) : {};

  if (!analysis.valid) return <ErrorAlert title="Preview unavailable" message="Fix the problems listed above to preview the form." />;
  return (
    <Card className="max-w-3xl">
      <CardContent className="grid gap-6">
        <FormRenderer schema={schema} answers={answers} onChange={setAnswers} errors={errors} renderFile={() => <p className="text-sm text-muted-foreground">Customers upload files here.</p>} />
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button onClick={() => setChecked(true)}>Check answers</Button>
          <Button
            variant="ghost"
            onClick={() => {
              setAnswers({});
              setChecked(false);
            }}
          >
            Clear
          </Button>
          {checked && Object.keys(errors).length === 0 && (
            <p className="flex items-center gap-1.5 text-sm text-success">
              <CheckCircle2 className="size-4" /> These answers would be accepted
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

const PublishDialog = ({
  open,
  onOpenChange,
  onPublish,
  loading,
  nextVersion,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublish: (note: string) => void;
  loading: boolean;
  nextVersion: number;
}) => {
  const [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Publish version ${nextVersion}`} description="New claims will use this version. Claims already started keep the version they began with.">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onPublish(note.trim());
          }}
        >
          <Field id="change-note" label="What changed? (optional)">
            <Textarea id="change-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Added a question about the vehicle's condition" />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              Publish
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const VersionsDialog = ({ formId, open, onOpenChange }: { formId: string; open: boolean; onOpenChange: (open: boolean) => void }) => {
  const versions = useFormVersions(formId, open);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Published versions" description="Versions never change once published.">
        {versions.isPending ? (
          <Skeleton className="h-24" />
        ) : !versions.data?.length ? (
          <p className="text-sm text-muted-foreground">Not published yet.</p>
        ) : (
          <ol className="grid gap-2">
            {versions.data.map((version) => (
              <li key={version._id} className="rounded-md border border-border px-3 py-2 text-sm">
                <p className="font-medium">Version {version.version}</p>
                <p className="text-xs text-muted-foreground">{formatDateTime(version.publishedAt)}</p>
                {version.changeNote && <p className="mt-1">{version.changeNote}</p>}
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
};
