import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import type { ClaimDetail, ClaimDocument, ClaimSummary } from "./types";

export interface ClaimListQuery {
  page: number;
  limit: number;
  search?: string;
  status?: string[];
  productId?: string;
  priority?: string;
  queue?: "actionable" | "assigned";
  sort?: string;
}

export const claimKeys = {
  all: ["claims"] as const,
  list: (query: ClaimListQuery) => ["claims", "list", query] as const,
  detail: (id: string) => ["claims", "detail", id] as const,
  documents: (id: string) => ["claims", "documents", id] as const,
  assignees: (id: string) => ["claims", "assignees", id] as const,
};

export const useClaims = (query: ClaimListQuery) =>
  useQuery({
    queryKey: claimKeys.list(query),
    queryFn: ({ signal }) => api.page<ClaimSummary>("/claims", { ...query }, signal),
    // Keep the current page on screen while the next one loads (no flashing table)
    placeholderData: keepPreviousData,
  });

export const useClaim = (id: string | undefined) =>
  useQuery({
    queryKey: claimKeys.detail(id ?? ""),
    queryFn: ({ signal }) => api.get<ClaimDetail>(`/claims/${id}`, undefined, signal),
    enabled: Boolean(id),
  });

export const useClaimDocuments = (id: string | undefined) =>
  useQuery({
    queryKey: claimKeys.documents(id ?? ""),
    queryFn: ({ signal }) => api.get<ClaimDocument[]>(`/claims/${id}/documents`, undefined, signal),
    enabled: Boolean(id),
  });

export const useAssignees = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: claimKeys.assignees(id),
    queryFn: ({ signal }) => api.get<Array<{ _id: string; name: string; role: string }>>(`/claims/${id}/assignees`, undefined, signal),
    enabled,
  });

/** After any change to a claim, its page, its documents and every list showing it are refreshed. */
const useRefreshClaims = () => {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: claimKeys.all });
};

export type StaffAction =
  | { type: "approve"; note?: string }
  | { type: "reject"; reason?: string }
  | { type: "request_info"; message: string }
  | { type: "escalate"; reason?: string };

const SUCCESS: Record<StaffAction["type"], string> = {
  approve: "Approval recorded",
  reject: "Claim rejected",
  request_info: "Information requested from the customer",
  escalate: "Claim escalated",
};

export const useClaimAction = (id: string) => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: (action: StaffAction) => api.post(`/claims/${id}/actions`, action),
    onSuccess: (_data, action) => {
      toast.success(SUCCESS[action.type]);
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};

export const useAssignClaim = (id: string) => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: (userId: string) => api.post(`/claims/${id}/assign`, { userId }),
    onSuccess: () => {
      toast.success("Claim assigned");
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};

export const useRespondToInfoRequest = (id: string) => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: (message: string) => api.post(`/claims/${id}/respond`, { message }),
    onSuccess: () => {
      toast.success("Reply sent. Your claim is back with our team.");
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};

export const useVerifyDocument = () => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: ({ documentId, ...body }: { documentId: string; status: "verified" | "rejected"; reason?: string }) =>
      api.patch(`/documents/${documentId}/verification`, body),
    onSuccess: (_data, input) => {
      toast.success(input.status === "verified" ? "Document verified" : "Document rejected");
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};

export const useAddComment = () => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: ({ documentId, ...body }: { documentId: string; text: string; internal: boolean }) =>
      api.post(`/documents/${documentId}/comments`, body),
    onSuccess: () => refresh(),
    onError: (error) => toast.error(errorMessage(error)),
  });
};

export const useUploadDocument = (claimId: string) => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: ({ file, documentKey, fieldKey }: { file: File; documentKey: string; fieldKey?: string }) => {
      const body = new FormData();
      body.append("file", file);
      body.append("documentKey", documentKey);
      if (fieldKey) body.append("fieldKey", fieldKey);
      return api.post<ClaimDocument>(`/claims/${claimId}/documents`, body);
    },
    onSuccess: () => {
      toast.success("Document uploaded");
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};

/** Files are served only to signed-in users with access, so they are fetched with the token, then opened. */
export const openDocument = async (document: Pick<ClaimDocument, "_id" | "originalName">) => {
  try {
    const { blob } = await api.blob(`/documents/${document._id}/download`);
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, "_blank", "noopener");
    if (!opened) {
      const link = Object.assign(window.document.createElement("a"), { href: url, download: document.originalName });
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    toast.error(errorMessage(error));
  }
};

export const useDeleteDocument = () => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: (documentId: string) => api.delete(`/documents/${documentId}`),
    onSuccess: () => refresh(),
    onError: (error) => toast.error(errorMessage(error)),
  });
};

/* ---------------------------- customer drafts ---------------------------- */

export const useCreateDraft = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (policyId: string) => api.post<{ _id: string }>("/claims", { policyId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: claimKeys.all }),
    onError: (error) => toast.error(errorMessage(error)),
  });
};

/** Draft saves: errors are handled by the form page (shown next to fields), so no toast here. */
export const useSaveAnswers = (claimId: string) =>
  useMutation({ mutationFn: (answers: Record<string, unknown>) => api.patch(`/claims/${claimId}/answers`, { answers }) });

export const useSubmitClaim = (claimId: string) => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: () => api.post<{ claimNumber: string; status: string }>(`/claims/${claimId}/submit`),
    onSuccess: () => refresh(),
  });
};

export const useDeleteDraft = (claimId: string) => {
  const refresh = useRefreshClaims();
  return useMutation({
    mutationFn: () => api.delete(`/claims/${claimId}`),
    onSuccess: () => {
      toast.success("Draft deleted");
      return refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};
