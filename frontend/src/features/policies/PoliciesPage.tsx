import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Plus, Search } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDebouncedValue, useListParams } from "@/hooks/useListParams";
import { ApiError, api, errorMessage } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/utils";
import type { PolicySummary } from "./MyPoliciesPage";

type StaffPolicy = PolicySummary & { customerId: { _id: string; name: string; email: string } };

/** Every policy in the organization; organization admins can issue new ones. */
export const PoliciesPage = () => {
  const { can } = useAuth();
  const { values, page, set } = useListParams(["status", "product"]);
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search);
  const [issuing, setIssuing] = useState(false);
  const products = useQuery({ queryKey: ["products", "options"], queryFn: () => api.page<{ _id: string; name: string }>("/products", { limit: 100 }), staleTime: 300_000 });

  const policies = useQuery({
    queryKey: ["policies", page, values, debounced],
    queryFn: () =>
      api.page<StaffPolicy>("/policies", { page, limit: 20, search: debounced || undefined, status: values.status || undefined, productId: values.product || undefined }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Policies"
        actions={
          can("policy:manage") && (
            <Button onClick={() => setIssuing(true)}>
              <Plus /> Issue policy
            </Button>
          )
        }
      />
      <div className="mb-4 grid gap-2 sm:flex sm:flex-wrap">
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              set({ page: null });
            }}
            placeholder="Search policy number..."
            aria-label="Search policies"
            className="pl-9"
          />
        </div>
        <Select value={values.product} onChange={(e) => set({ product: e.target.value })} aria-label="Product" className="sm:w-52">
          <option value="">All products</option>
          {products.data?.data.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="sm:w-40">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="cancelled">Cancelled</option>
        </Select>
      </div>

      {policies.isError && <ErrorAlert message={errorMessage(policies.error)} />}
      {policies.isPending ? (
        <Skeleton className="h-64" />
      ) : !policies.data?.data.length ? (
        <Card>
          <EmptyState icon={<FileText />} title="No policies found" />
        </Card>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Policy</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="hidden md:table-cell">Cover</TableHead>
                <TableHead className="text-right">Sum insured</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {policies.data.data.map((policy) => (
                <TableRow key={policy._id}>
                  <TableCell>
                    <p className="font-medium">{policy.policyNumber}</p>
                    {policy.insuredItem && <p className="text-xs text-muted-foreground">{policy.insuredItem}</p>}
                  </TableCell>
                  <TableCell>
                    <p>{policy.customerId?.name}</p>
                    <p className="text-xs text-muted-foreground">{policy.customerId?.email}</p>
                  </TableCell>
                  <TableCell>{policy.productId?.name}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {formatDate(policy.startDate)} – {formatDate(policy.endDate)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(policy.sumInsured)}</TableCell>
                  <TableCell>{policy.status === "active" ? <Badge tone="success">Active</Badge> : <Badge>Cancelled</Badge>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination meta={policies.data.meta} onPageChange={(next) => set({ page: next })} />
        </>
      )}
      {issuing && <IssuePolicyDialog products={products.data?.data ?? []} onClose={() => setIssuing(false)} />}
    </>
  );
};

const today = () => new Date().toISOString().slice(0, 10);
const inAYear = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
};

const IssuePolicyDialog = ({ products, onClose }: { products: Array<{ _id: string; name: string }>; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const customers = useQuery({ queryKey: ["users", "customers"], queryFn: () => api.page<{ _id: string; name: string; email: string }>("/users", { role: "customer", isActive: "true", limit: 100 }) });
  const [form, setForm] = useState({ customerId: "", productId: products[0]?._id ?? "", startDate: today(), endDate: inAYear(), sumInsured: 20000, insuredItem: "" });
  const issue = useMutation({
    mutationFn: () => api.post<{ policyNumber: string }>("/policies", { ...form, insuredItem: form.insuredItem || undefined }),
    onSuccess: (policy) => {
      toast.success(`Policy ${policy.policyNumber} issued`);
      onClose();
      return queryClient.invalidateQueries({ queryKey: ["policies"] });
    },
  });
  const errors = issue.error instanceof ApiError ? issue.error.fieldErrors : {};

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title="Issue policy">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            issue.mutate();
          }}
        >
          {issue.isError && !Object.keys(errors).length && <ErrorAlert message={errorMessage(issue.error)} />}
          <Field id="pol-customer" label="Customer" required>
            <Select id="pol-customer" value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
              <option value="">{customers.isPending ? "Loading…" : "Choose a customer"}</option>
              {customers.data?.data.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} ({c.email})
                </option>
              ))}
            </Select>
          </Field>
          <Field id="pol-product" label="Product" required>
            <Select id="pol-product" value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
              {products.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="pol-start" label="Starts" error={errors.startDate}>
              <Input id="pol-start" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </Field>
            <Field id="pol-end" label="Ends" error={errors.endDate}>
              <Input id="pol-end" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </Field>
          </div>
          <Field id="pol-sum" label="Sum insured" error={errors.sumInsured}>
            <Input id="pol-sum" type="number" min={1} value={form.sumInsured} onChange={(e) => setForm({ ...form, sumInsured: Number(e.target.value) })} />
          </Field>
          <Field id="pol-item" label="Insured item (optional)">
            <Input id="pol-item" value={form.insuredItem} onChange={(e) => setForm({ ...form, insuredItem: e.target.value })} placeholder="Toyota Corolla 2021" />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.customerId || !form.productId || form.endDate <= form.startDate} loading={issue.isPending}>
              Issue policy
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
