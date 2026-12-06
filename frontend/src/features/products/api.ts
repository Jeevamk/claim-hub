import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Expression, FormSchema, InsuranceType } from "@claimhub/shared";
import { api, errorMessage } from "@/lib/api";
import type { ProductDocument } from "@/features/claims/types";

export interface EligibilityRule {
  key: string;
  name: string;
  expression: Expression;
  message: string;
}

export interface Product {
  _id: string;
  name: string;
  code: string;
  insuranceType: InsuranceType;
  description?: string;
  status: "active" | "archived";
  coverage: { currency: string; maxClaimAmount: number; deductible: number; claimWindowDays: number };
  eligibilityRules: EligibilityRule[];
  requiredDocuments: ProductDocument[];
  formId: string | null;
  fieldMapping?: { amount: string; incidentDate: string } | null;
  workflowId: string | null;
  updatedAt: string;
}

export const useProducts = () =>
  useQuery({
    queryKey: ["products", "manage"],
    queryFn: ({ signal }) => api.page<Product>("/products", { limit: 100, sort: "name" }, signal),
  });

export const useCreateProduct = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; code: string; insuranceType: InsuranceType; coverage: { maxClaimAmount: number; currency?: string } }) =>
      api.post<Product>("/products", input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products"] }),
  });
};

export const useUpdateProduct = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<Product, "_id" | "updatedAt">>) => api.patch<Product>(`/products/${id}`, patch),
    onSuccess: () => {
      toast.success("Product saved");
      return queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
};

/** Published forms (only those can be attached) and the latest version's schema for field mapping. */
export const usePublishedForms = () =>
  useQuery({
    queryKey: ["forms", "published-options"],
    queryFn: async () => (await api.page<{ _id: string; name: string; latestVersion: number }>("/forms", { limit: 100, sort: "name" })).data.filter((f) => f.latestVersion > 0),
  });

export const useLatestFormSchema = (form: { _id: string; latestVersion: number } | undefined) =>
  useQuery({
    queryKey: ["forms", "version-schema", form?._id, form?.latestVersion],
    queryFn: () => api.get<{ schema: FormSchema }>(`/forms/${form!._id}/versions/${form!.latestVersion}`),
    enabled: Boolean(form),
    staleTime: Infinity,
  });

export const usePublishedWorkflows = () =>
  useQuery({
    queryKey: ["workflows", "published-options"],
    queryFn: async () =>
      (await api.page<{ _id: string; name: string; latestVersion: number; description?: string }>("/workflows", { limit: 100, sort: "name" })).data.filter((w) => w.latestVersion > 0),
  });
