import { useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormSchema, LeafField, WorkflowDefinition, WorkflowIssue } from "@claimhub/shared";
import { fieldTargets, type ConditionTarget } from "@/components/rules/ConditionEditor";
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

/**
 * Answer fields a workflow's conditions can use: the latest published form of
 * every product attached to this workflow. Fields that share a key across
 * forms appear once.
 */
export const useAnswerTargets = (workflowId: string): ConditionTarget[] => {
  const products = useQuery({
    queryKey: ["products", "manage-options"],
    queryFn: () => api.page<{ _id: string; formId: string | null; workflowId: string | null }>("/products", { limit: 100 }),
    staleTime: 60_000,
  });
  const forms = useQuery({
    queryKey: ["forms", "published-options"],
    queryFn: async () => (await api.page<{ _id: string; name: string; latestVersion: number }>("/forms", { limit: 100, sort: "name" })).data.filter((f) => f.latestVersion > 0),
    staleTime: 60_000,
  });

  const formIds = [...new Set((products.data?.data ?? []).filter((p) => p.workflowId === workflowId && p.formId).map((p) => p.formId!))];
  const linked = (forms.data ?? []).filter((f) => formIds.includes(f._id));
  const schemas = useQueries({
    queries: linked.map((form) => ({
      queryKey: ["forms", "version-schema", form._id, form.latestVersion],
      queryFn: () => api.get<{ schema: FormSchema }>(`/forms/${form._id}/versions/${form.latestVersion}`),
      staleTime: Infinity,
    })),
  });

  const loaded = schemas.map((q) => q.data?.schema);
  // Published versions never change, so which versions are loaded identifies the result
  const signature = linked.map((f, i) => `${f._id}@${f.latestVersion}:${loaded[i] ? 1 : 0}`).join("|");
  return useMemo(() => {
    const fields = new Map<string, LeafField>();
    for (const schema of loaded) {
      for (const field of schema?.sections.flatMap((s) => s.fields) ?? []) if (field.type !== "group" && !fields.has(field.key)) fields.set(field.key, field);
    }
    return fieldTargets([...fields.values()], "answers.");
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps
};
