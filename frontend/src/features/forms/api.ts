import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormSchema, SchemaIssue } from "@claimhub/shared";
import { api } from "@/lib/api";

export interface FormRecord {
  _id: string;
  name: string;
  description?: string;
  status: "active" | "archived";
  draft: { schema: FormSchema; revision: number; updatedAt: string };
  publishedRevision: number;
  latestVersion: number;
  hasUnpublishedChanges: boolean;
  updatedAt: string;
}

export interface FormVersionSummary {
  _id: string;
  version: number;
  changeNote?: string;
  publishedAt: string;
  publishedBy: string;
}

const keys = {
  list: (query: object) => ["forms", "list", query] as const,
  detail: (id: string) => ["forms", "detail", id] as const,
  versions: (id: string) => ["forms", "versions", id] as const,
};

export const useForms = (query: { page: number; search?: string }) =>
  useQuery({
    queryKey: keys.list(query),
    queryFn: ({ signal }) => api.page<Omit<FormRecord, "draft"> & { draft: { revision: number; updatedAt: string } }>("/forms", { ...query, limit: 20, sort: "-updatedAt" }, signal),
  });

export const useFormRecord = (id: string) =>
  useQuery({
    queryKey: keys.detail(id),
    queryFn: ({ signal }) => api.get<{ form: FormRecord; issues: SchemaIssue[] }>(`/forms/${id}`, undefined, signal),
    // The builder owns the draft while open; refetching mid-edit would fight the editor
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

export const useFormVersions = (id: string, enabled: boolean) =>
  useQuery({ queryKey: keys.versions(id), queryFn: () => api.get<FormVersionSummary[]>(`/forms/${id}/versions`), enabled });

export const useCreateForm = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; description?: string }) => api.post<{ form: FormRecord }>("/forms", input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["forms"] }),
  });
};

export const useSaveFormDraft = (id: string) =>
  useMutation({
    mutationFn: (input: { schema: FormSchema; revision: number }) => api.put<{ form: FormRecord; issues: SchemaIssue[] }>(`/forms/${id}/draft`, input),
  });

export const usePublishForm = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { revision: number; changeNote?: string }) => api.post<FormVersionSummary>(`/forms/${id}/publish`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["forms"] }),
  });
};

export const useRenameForm = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string }) => api.patch(`/forms/${id}`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["forms", "list"] }),
  });
};
