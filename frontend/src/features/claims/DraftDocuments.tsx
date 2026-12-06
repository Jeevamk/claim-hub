import { useRef } from "react";
import { CheckCircle2, Circle, FileText, Paperclip, Trash2, Upload } from "lucide-react";
import type { LeafField } from "@claimhub/shared";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import { openDocument, useDeleteDocument, useUploadDocument } from "./api";
import type { ClaimDocument, ProductDocument } from "./types";

const ALL_TYPES = "application/pdf,image/jpeg,image/png,image/webp";
const TYPE_NAMES: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" };

/** A hidden file input behind a normal button (keeps the button's look and keyboard focus). */
const PickFile = ({
  accept,
  onFile,
  loading,
  label,
  variant = "outline",
}: {
  accept: string;
  onFile: (file: File) => void;
  loading: boolean;
  label: string;
  variant?: "outline" | "ghost";
}) => {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
      <Button size="sm" variant={variant} loading={loading} onClick={() => input.current?.click()}>
        <Upload /> {label}
      </Button>
    </>
  );
};

const FileRow = ({ document, onRemove, removing }: { document: ClaimDocument; onRemove: () => void; removing: boolean }) => (
  <li className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm">
    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    <button type="button" onClick={() => openDocument(document)} className="min-w-0 flex-1 truncate text-left hover:text-primary">
      {document.originalName}
    </button>
    {document.status === "pending" && (
      <Button size="icon-sm" variant="ghost" onClick={onRemove} loading={removing} aria-label={`Remove ${document.originalName}`}>
        <Trash2 />
      </Button>
    )}
  </li>
);

/**
 * The documents a draft needs, one slot per required document, plus any others.
 * Each slot only accepts the file types the product allows; the server checks
 * the real type again from the file's content.
 */
export const DraftDocuments = ({
  claimId,
  required,
  documents,
  loading,
}: {
  claimId: string;
  required: ProductDocument[];
  documents: ClaimDocument[];
  loading: boolean;
}) => {
  const upload = useUploadDocument(claimId);
  const remove = useDeleteDocument();
  if (loading) return <Skeleton className="h-24" />;

  const slotDocs = (key: string) => documents.filter((d) => d.documentKey === key && !d.fieldKey && d.status !== "rejected");
  const requiredKeys = new Set(required.map((r) => r.key));
  const others = documents.filter((d) => !d.fieldKey && !requiredKeys.has(d.documentKey));
  const uploading = (key: string) => upload.isPending && upload.variables?.documentKey === key;

  return (
    <div className="grid gap-4">
      {required.length === 0 && <p className="text-sm text-muted-foreground">This product does not ask for specific documents.</p>}
      {required.map((slot) => {
        const files = slotDocs(slot.key);
        return (
          <div key={slot.key} className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                {files.length ? (
                  <CheckCircle2 className="mt-0.5 size-4 text-success" aria-label="Uploaded" />
                ) : (
                  <Circle className="mt-0.5 size-4 text-muted-foreground" aria-label="Missing" />
                )}
                <div>
                  <p className="text-sm font-medium">
                    {slot.label}
                    {!slot.mandatory && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(needed for your answers)</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {slot.description ? `${slot.description} · ` : ""}
                    {slot.acceptedTypes.map((t) => TYPE_NAMES[t] ?? t).join(", ")}
                  </p>
                </div>
              </div>
              <PickFile
                accept={slot.acceptedTypes.join(",")}
                loading={uploading(slot.key)}
                label={files.length ? "Add another" : "Upload"}
                onFile={(file) => upload.mutate({ file, documentKey: slot.key })}
              />
            </div>
            {files.length > 0 && (
              <ul className="grid gap-1.5 pl-6">
                {files.map((d) => (
                  <FileRow key={d._id} document={d} onRemove={() => remove.mutate(d._id)} removing={remove.isPending && remove.variables === d._id} />
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <div className="grid gap-2 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Other documents (optional)</p>
          <PickFile accept={ALL_TYPES} loading={uploading("other")} label="Upload" variant="ghost" onFile={(file) => upload.mutate({ file, documentKey: "other" })} />
        </div>
        {others.length > 0 && (
          <ul className="grid gap-1.5">
            {others.map((d) => (
              <FileRow key={d._id} document={d} onRemove={() => remove.mutate(d._id)} removing={remove.isPending && remove.variables === d._id} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** A form "file" field: its answer is the list of document ids uploaded for it. */
export const FileFieldUpload = ({
  claimId,
  field,
  value,
  onChange,
  documents,
}: {
  claimId: string;
  field: Extract<LeafField, { type: "file" }>;
  value: string[];
  onChange: (ids: string[]) => void;
  documents: ClaimDocument[];
}) => {
  const upload = useUploadDocument(claimId);
  const remove = useDeleteDocument();
  const max = field.maxFiles ?? 1;
  const files = value.map((id) => documents.find((d) => d._id === id)).filter((d): d is ClaimDocument => Boolean(d));

  return (
    <div className="grid gap-2">
      {files.length > 0 && (
        <ul className="grid gap-1.5">
          {files.map((d) => (
            <FileRow
              key={d._id}
              document={d}
              removing={remove.isPending && remove.variables === d._id}
              onRemove={() => remove.mutate(d._id, { onSuccess: () => onChange(value.filter((id) => id !== d._id)) })}
            />
          ))}
        </ul>
      )}
      {value.length < max && (
        <div className="flex items-center gap-2">
          <Paperclip className="size-4 text-muted-foreground" aria-hidden />
          <PickFile
            accept={field.accept?.length ? field.accept.join(",") : ALL_TYPES}
            loading={upload.isPending}
            label="Attach file"
            onFile={(file) => upload.mutate({ file, documentKey: "other", fieldKey: field.key }, { onSuccess: (doc) => onChange([...value, doc._id]) })}
          />
        </div>
      )}
    </div>
  );
};
