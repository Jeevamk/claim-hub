import type { ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertCircle,
  Calculator,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Eye,
  FileUp,
  GripVertical,
  Hash,
  List,
  ListPlus,
  Plus,
  Rows3,
  Type,
  TextQuote,
} from "lucide-react";
import { FIELD_TYPES, type FieldType, type FormField, type FormSchema, type FormSection } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FIELD_TYPE_LABELS } from "./model";

export const FIELD_ICONS: Record<FieldType, typeof Type> = {
  text: Type,
  textarea: TextQuote,
  number: Hash,
  date: Calendar,
  select: List,
  radio: CircleDot,
  checkbox: CheckSquare,
  file: FileUp,
  group: Rows3,
};

export type Selection = { kind: "field" | "section"; key: string } | null;

/* --------------------------------- palette -------------------------------- */

const PaletteItem = ({ type, onAdd }: { type: FieldType; onAdd: (type: FieldType) => void }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `palette:${type}`, data: { from: "palette", type } });
  const Icon = FIELD_ICONS[type];
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      onClick={() => onAdd(type)}
      className={cn(
        "flex w-full cursor-grab items-center gap-2.5 rounded-md border border-border bg-surface px-2.5 py-2 text-left text-[13px] transition-colors hover:border-primary/50 hover:bg-accent/40 active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
      aria-label={`Add ${FIELD_TYPE_LABELS[type]} (click, or drag onto the form)`}
    >
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      {FIELD_TYPE_LABELS[type]}
    </button>
  );
};

/** Field types to drag onto the form (or click to add to the selected section). */
export const Palette = ({ onAdd }: { onAdd: (type: FieldType) => void }) => (
  <div className="grid gap-1.5">
    <p className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Fields</p>
    {FIELD_TYPES.map((type) => (
      <PaletteItem key={type} type={type} onAdd={onAdd} />
    ))}
  </div>
);

/* ---------------------------------- canvas --------------------------------- */

const FieldCard = ({
  field,
  selected,
  hasIssue,
  onSelect,
  onNudge,
  children,
}: {
  field: FormField;
  selected: boolean;
  hasIssue: boolean;
  onSelect: () => void;
  onNudge: (delta: -1 | 1) => void;
  children?: ReactNode;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `field:${field.key}`, data: { from: "canvas", key: field.key } });
  const Icon = FIELD_ICONS[field.type];
  const calculated = "calculate" in field && field.calculate !== undefined;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group rounded-md border bg-surface transition-colors",
        selected ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40",
        hasIssue && !selected && "border-danger/60",
        isDragging && "z-10 opacity-60 shadow-lg",
      )}
    >
      <div className="flex items-center gap-1.5 p-2">
        <button
          type="button"
          {...listeners}
          {...attributes}
          className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-surface-muted active:cursor-grabbing"
          aria-label={`Drag ${field.label}`}
        >
          <GripVertical className="size-4" />
        </button>
        <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-pressed={selected}>
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {field.label}
              {field.required && <span className="ml-0.5 text-danger">*</span>}
            </span>
            <span className="block truncate font-mono text-[11px] text-muted-foreground">{field.key}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
            {field.visibleWhen && <Eye className="size-3.5" aria-label="Shown conditionally" />}
            {field.requiredWhen && <AlertCircle className="size-3.5" aria-label="Required conditionally" />}
            {calculated && <Calculator className="size-3.5" aria-label="Calculated" />}
            {hasIssue && <AlertCircle className="size-3.5 text-danger" aria-label="Has problems" />}
          </span>
        </button>
        <div className="flex flex-col opacity-60 group-hover:opacity-100">
          <button type="button" onClick={() => onNudge(-1)} className="rounded p-0.5 hover:bg-surface-muted" aria-label={`Move ${field.label} up`}>
            <ChevronUp className="size-3.5" />
          </button>
          <button type="button" onClick={() => onNudge(1)} className="rounded p-0.5 hover:bg-surface-muted" aria-label={`Move ${field.label} down`}>
            <ChevronDown className="size-3.5" />
          </button>
        </div>
      </div>
      {children}
    </div>
  );
};

/** A group's rows editor inside its card: child fields, selectable, reordered with arrows. */
const GroupChildren = ({
  field,
  selection,
  issueKeys,
  onSelect,
  onNudge,
  onAddChild,
}: {
  field: Extract<FormField, { type: "group" }>;
  selection: Selection;
  issueKeys: Set<string>;
  onSelect: (key: string) => void;
  onNudge: (key: string, delta: -1 | 1) => void;
  onAddChild: (type: Exclude<FieldType, "group">) => void;
}) => (
  <div className="grid gap-1.5 border-t border-dashed border-border bg-surface-muted/40 p-2 pl-8">
    {field.fields.map((child) => {
      const Icon = FIELD_ICONS[child.type];
      const selected = selection?.kind === "field" && selection.key === child.key;
      return (
        <div
          key={child.key}
          className={cn("flex items-center gap-2 rounded border bg-surface px-2 py-1.5", selected ? "border-primary" : "border-border", issueKeys.has(child.key) && !selected && "border-danger/60")}
        >
          <button type="button" onClick={() => onSelect(child.key)} className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm" aria-pressed={selected}>
            <Icon className="size-3.5 text-muted-foreground" aria-hidden />
            <span className="truncate">{child.label}</span>
            <span className="truncate font-mono text-[11px] text-muted-foreground">{child.key}</span>
          </button>
          <button type="button" onClick={() => onNudge(child.key, -1)} className="rounded p-0.5 hover:bg-surface-muted" aria-label={`Move ${child.label} up`}>
            <ChevronUp className="size-3.5" />
          </button>
          <button type="button" onClick={() => onNudge(child.key, 1)} className="rounded p-0.5 hover:bg-surface-muted" aria-label={`Move ${child.label} down`}>
            <ChevronDown className="size-3.5" />
          </button>
        </div>
      );
    })}
    <Select
      value=""
      onChange={(e) => e.target.value && onAddChild(e.target.value as Exclude<FieldType, "group">)}
      aria-label={`Add a field to ${field.label}`}
      className="max-w-56"
    >
      <option value="">+ Add field to group…</option>
      {FIELD_TYPES.filter((t) => t !== "group").map((t) => (
        <option key={t} value={t}>
          {FIELD_TYPE_LABELS[t]}
        </option>
      ))}
    </Select>
  </div>
);

const SectionCard = ({
  section,
  index,
  total,
  selection,
  issueKeys,
  onSelect,
  onNudgeField,
  onMoveSection,
  onAddChild,
}: {
  section: FormSection;
  index: number;
  total: number;
  selection: Selection;
  issueKeys: Set<string>;
  onSelect: (selection: Selection) => void;
  onNudgeField: (key: string, delta: -1 | 1) => void;
  onMoveSection: (delta: -1 | 1) => void;
  onAddChild: (groupKey: string, type: Exclude<FieldType, "group">) => void;
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: `section:${section.key}`, data: { from: "section", sectionKey: section.key } });
  const selected = selection?.kind === "section" && selection.key === section.key;

  return (
    <section className={cn("rounded-lg border bg-surface-muted/30 p-3", selected ? "border-primary" : "border-border", issueKeys.has(section.key) && "border-danger/60")}>
      <div className="mb-2 flex items-center gap-2">
        <button type="button" onClick={() => onSelect({ kind: "section", key: section.key })} className="min-w-0 flex-1 text-left" aria-pressed={selected}>
          <span className="block truncate font-semibold">{section.title}</span>
          {section.visibleWhen && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Eye className="size-3" aria-hidden /> Shown conditionally
            </span>
          )}
        </button>
        <Button variant="ghost" size="icon-sm" onClick={() => onMoveSection(-1)} disabled={index === 0} aria-label={`Move section ${section.title} up`}>
          <ChevronUp />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => onMoveSection(1)} disabled={index === total - 1} aria-label={`Move section ${section.title} down`}>
          <ChevronDown />
        </Button>
      </div>

      <SortableContext items={section.fields.map((f) => `field:${f.key}`)} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className={cn("grid min-h-14 gap-2 rounded-md transition-colors", isOver && "bg-accent/50", !section.fields.length && "border border-dashed border-input")}>
          {section.fields.length === 0 && (
            <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
              <ListPlus className="size-4" aria-hidden /> Drag fields here
            </p>
          )}
          {section.fields.map((field) => (
            <FieldCard
              key={field.key}
              field={field}
              selected={selection?.kind === "field" && selection.key === field.key}
              hasIssue={issueKeys.has(field.key)}
              onSelect={() => onSelect({ kind: "field", key: field.key })}
              onNudge={(delta) => onNudgeField(field.key, delta)}
            >
              {field.type === "group" && (
                <GroupChildren
                  field={field}
                  selection={selection}
                  issueKeys={issueKeys}
                  onSelect={(key) => onSelect({ kind: "field", key })}
                  onNudge={onNudgeField}
                  onAddChild={(type) => onAddChild(field.key, type)}
                />
              )}
            </FieldCard>
          ))}
        </div>
      </SortableContext>
    </section>
  );
};

export const Canvas = ({
  schema,
  selection,
  issueKeys,
  onSelect,
  onNudgeField,
  onMoveSection,
  onAddSection,
  onAddChild,
}: {
  schema: FormSchema;
  selection: Selection;
  issueKeys: Set<string>;
  onSelect: (selection: Selection) => void;
  onNudgeField: (key: string, delta: -1 | 1) => void;
  onMoveSection: (key: string, delta: -1 | 1) => void;
  onAddSection: () => void;
  onAddChild: (groupKey: string, type: Exclude<FieldType, "group">) => void;
}) => (
  <div className="grid gap-3">
    {schema.sections.map((section, index) => (
      <SectionCard
        key={section.key}
        section={section}
        index={index}
        total={schema.sections.length}
        selection={selection}
        issueKeys={issueKeys}
        onSelect={onSelect}
        onNudgeField={onNudgeField}
        onMoveSection={(delta) => onMoveSection(section.key, delta)}
        onAddChild={onAddChild}
      />
    ))}
    <Button variant="outline" onClick={onAddSection} className="justify-self-start">
      <Plus /> Add section
    </Button>
  </div>
);
