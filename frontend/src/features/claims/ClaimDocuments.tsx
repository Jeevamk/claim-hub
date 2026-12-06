import { Fragment, useRef, useState, type FormEvent } from "react";
import { Check, CheckCircle2, Clock, ExternalLink, FileText, Image, MessageSquare, Upload, X, XCircle } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, Skeleton } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn, formatDateTime } from "@/lib/utils";
import { openDocument, useAddComment, useClaimDocuments, useUploadDocument, useVerifyDocument } from "./api";
import type { ClaimDocument, ClaimRecord } from "./types";

const ACTIVE = ["in_review", "info_requested"];

const VerificationBadge = ({ status }: { status: ClaimDocument["status"] }) =>
  status === "verified" ? (
    <span className="inline-flex items-center gap-1.5 text-success">
      <CheckCircle2 className="size-4" aria-hidden /> Verified
    </span>
  ) : status === "rejected" ? (
    <span className="inline-flex items-center gap-1.5 text-danger">
      <XCircle className="size-4" aria-hidden /> Rejected
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <Clock className="size-4" aria-hidden /> Pending
    </span>
  );

const sizeLabel = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/**
 * The claim's evidence: what was uploaded, what is still missing, and (for staff)
 * verification and comments. The server decides who may do what; buttons only
 * appear when the action can succeed.
 */
export const ClaimDocuments = ({ claim }: { claim: ClaimRecord }) => {
  const { can } = useAuth();
  const documents = useClaimDocuments(claim._id);
  const verify = useVerifyDocument();
  const [rejecting, setRejecting] = useState<ClaimDocument | null>(null);
  const [openComments, setOpenComments] = useState<string | null>(null);

  const isStaff = can("claim:read_all");
  const canVerify = can("document:verify") && ACTIVE.includes(claim.status);
  const canUpload = can("document:upload") && (isStaff ? ACTIVE.includes(claim.status) : ["draft", "info_requested"].includes(claim.status));

  const slots = [...claim.requiredDocuments, ...claim.extraDocuments];
  const labelFor = (key: string) => slots.find((slot) => slot.key === key)?.label ?? (key === "other" ? "Other" : key);
  const missing = slots.filter((slot) => !documents.data?.some((d) => d.documentKey === slot.key && d.status !== "rejected"));

  if (documents.isPending) return <Skeleton className="h-32" />;
  const list = documents.data ?? [];

  return (
    <div className="grid gap-4">
      {missing.length > 0 && (
        <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm">
          <span className="font-medium text-warning">Still needed: </span>
          {missing.map((slot) => slot.label).join(", ")}
        </div>
      )}

      {list.length === 0 ? (
        <EmptyState icon={<FileText />} title="No documents yet" className="py-6" />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-surface-muted">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">File name</th>
                <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">Type</th>
                <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">Verification</th>
                <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((document) => (
                <Fragment key={document._id}>
                  <tr className="border-t border-border">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => openDocument(document)}
                        className="group flex max-w-64 items-center gap-2 text-left hover:text-primary"
                        title="Open"
                      >
                        {document.mimeType.startsWith("image/") ? (
                          <Image className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        ) : (
                          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        )}
                        <span className="truncate">{document.originalName}</span>
                        <ExternalLink className="size-3 shrink-0 opacity-0 group-hover:opacity-100" aria-hidden />
                      </button>
                      <p className="pl-6 text-xs text-muted-foreground">
                        {sizeLabel(document.size)} · {document.uploadedBy?.name ?? "Unknown"}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">{labelFor(document.documentKey)}</td>
                    <td className="px-3 py-2.5">
                      <VerificationBadge status={document.status} />
                      {document.status === "rejected" && document.rejectionReason && (
                        <p className="mt-0.5 max-w-56 text-xs text-muted-foreground">{document.rejectionReason}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        {canVerify && document.status === "pending" && (
                          <>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              className="text-success hover:bg-success-soft"
                              aria-label={`Verify ${document.originalName}`}
                              title="Verify"
                              loading={verify.isPending && verify.variables?.documentId === document._id}
                              onClick={() => verify.mutate({ documentId: document._id, status: "verified" })}
                            >
                              <Check />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              className="text-danger hover:bg-danger-soft"
                              aria-label={`Reject ${document.originalName}`}
                              title="Reject"
                              onClick={() => setRejecting(document)}
                            >
                              <X />
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-expanded={openComments === document._id}
                          onClick={() => setOpenComments(openComments === document._id ? null : document._id)}
                        >
                          <MessageSquare />
                          {document.comments.length > 0 && <span className="tabular-nums">{document.comments.length}</span>}
                          <span className="sr-only">Comments</span>
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {openComments === document._id && (
                    <tr className="border-t border-border bg-surface-muted/40">
                      <td colSpan={4} className="px-3 py-3">
                        <Comments document={document} isStaff={isStaff} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canUpload && <UploadButton claimId={claim._id} slots={missing.length ? missing : slots} />}

      <RejectDocumentDialog
        key={rejecting?._id ?? "closed"}
        document={rejecting}
        onClose={() => setRejecting(null)}
        onConfirm={(reason) =>
          rejecting && verify.mutate({ documentId: rejecting._id, status: "rejected", reason }, { onSuccess: () => setRejecting(null) })
        }
        loading={verify.isPending}
      />
    </div>
  );
};

const RejectDocumentDialog = ({
  document,
  onClose,
  onConfirm,
  loading,
}: {
  document: ClaimDocument | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  loading: boolean;
}) => {
  const [reason, setReason] = useState("");
  return (
    <Dialog open={Boolean(document)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent title="Reject document" description={`The customer is told why "${document?.originalName}" was not accepted.`}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onConfirm(reason.trim());
          }}
        >
          <Field id="reject-reason" label="Reason" required>
            <Textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="The photo is too blurry to read" autoFocus />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={!reason.trim()} loading={loading}>
              Reject document
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const Comments = ({ document, isStaff }: { document: ClaimDocument; isStaff: boolean }) => {
  const add = useAddComment();
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(isStaff);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    add.mutate({ documentId: document._id, text: text.trim(), internal: isStaff && internal }, { onSuccess: () => setText("") });
  };

  return (
    <div className="grid gap-3">
      {document.comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      ) : (
        <ul className="grid gap-2">
          {document.comments.map((comment) => (
            <li key={comment._id} className={cn("rounded-md border border-border bg-surface px-3 py-2", comment.internal && "border-dashed")}>
              <p className="text-sm">{comment.text}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {comment.authorId?.name ?? comment.authorRole} · {formatDateTime(comment.at)}
                {comment.internal && <Badge className="ml-2 py-0">Internal</Badge>}
              </p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="grid gap-2 sm:flex sm:items-end">
        <label className="sr-only" htmlFor={`comment-${document._id}`}>
          Add a comment
        </label>
        <Textarea
          id={`comment-${document._id}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a comment"
          className="min-h-9 flex-1"
          rows={1}
        />
        <div className="flex items-center gap-3">
          {isStaff && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="accent-primary" />
              Internal note
            </label>
          )}
          <Button type="submit" size="sm" disabled={!text.trim()} loading={add.isPending}>
            Comment
          </Button>
        </div>
      </form>
    </div>
  );
};

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

export const UploadButton = ({ claimId, slots }: { claimId: string; slots: Array<{ key: string; label: string }> }) => {
  const upload = useUploadDocument(claimId);
  const input = useRef<HTMLInputElement>(null);
  const [documentKey, setDocumentKey] = useState(slots[0]?.key ?? "other");

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={documentKey} onChange={(e) => setDocumentKey(e.target.value)} aria-label="Document type" className="min-w-48 flex-1 sm:flex-none">
        {slots.map((slot) => (
          <option key={slot.key} value={slot.key}>
            {slot.label}
          </option>
        ))}
        <option value="other">Other document</option>
      </Select>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload.mutate({ file, documentKey });
          event.target.value = "";
        }}
      />
      <Button variant="outline" onClick={() => input.current?.click()} loading={upload.isPending}>
        <Upload /> Upload file
      </Button>
      <p className="w-full text-xs text-muted-foreground">PDF, JPEG, PNG or WebP. The file type is checked on the server.</p>
    </div>
  );
};
