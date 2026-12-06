import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { WorkflowDefinition, WorkflowIssue } from "@claimhub/shared";
import { api } from "@/lib/api";
import type { VersionSummary } from "@/components/versioning/VersioningParts";

export interface WorkflowRecord {
  _id: string;
  name: string;
  description?: string;
  status: "active" | "archived";
  draft: { definition: WorkflowDefinition; revision: number; updatedAt: string };
  publishedRevision: number;
  latestVersion: number;
  hasUnpublishedChanges?: boolean;
  updatedAt: string;
}

export const useWorkflows = (query: { page: number; search?: string; limit?: number }) =>
  useQuery({
    queryKey: ["workflows", "list", query],
    queryFn: ({ signal }) => api.page<WorkflowRecord>("/workflows", { limit: 20, sort: "-updatedAt", ...query }, signal),
  });

export const useWorkflowRecord = (id: string) =>
  useQuery({
    queryKey: ["workflows", "detail", id],
    queryFn: ({ signal }) => api.get<{ workflow: WorkflowRecord; issues: WorkflowIssue[] }>(`/workflows/${id}`, undefined, signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

export const useWorkflowVersions = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ["workflows", "versions", id], queryFn: () => api.get<VersionSummary[]>(`/workflows/${id}/versions`), enabled });

export const useCreateWorkflow = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; description?: string }) => api.post<{ workflow: WorkflowRecord }>("/workflows", input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workflows"] }),
  });
};

export const useSaveWorkflowDraft = (id: string) =>
  useMutation({
    mutationFn: (input: { definition: WorkflowDefinition; revision: number }) =>
      api.put<{ workflow: WorkflowRecord; issues: WorkflowIssue[] }>(`/workflows/${id}/draft`, input),
  });

export const usePublishWorkflow = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { revision: number; changeNote?: string }) => api.post<VersionSummary>(`/workflows/${id}/publish`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workflows"] }),
  });
};
