import { useState } from "react";
import { useNavigate } from "react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, LogIn, MoreHorizontal, Plus, Search } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDebouncedValue, useListParams } from "@/hooks/useListParams";
import { ApiError, api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface Organization {
  _id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
  contactEmail?: string;
  createdAt: string;
}

/** Super Admin: every insurance company on the platform (as in the design). */
export const OrganizationsPage = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { switchOrganization } = useAuth();
  const { page, set } = useListParams([]);
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search);
  const [creating, setCreating] = useState(false);
  const { confirm, dialog } = useConfirm();

  const organizations = useQuery({
    queryKey: ["organizations", page, debounced],
    queryFn: () => api.page<Organization>("/organizations", { page, limit: 20, search: debounced || undefined }),
    placeholderData: keepPreviousData,
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Organization["status"] }) => api.patch(`/organizations/${id}`, { status }),
    onSuccess: (_d, input) => {
      toast.success(input.status === "suspended" ? "Organization suspended; its users are signed out" : "Organization reactivated");
      return queryClient.invalidateQueries({ queryKey: ["organizations"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <PageHeader title="Organizations" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              set({ page: null });
            }}
            placeholder="Search organizations..."
            aria-label="Search organizations"
            className="pl-9"
          />
        </div>
        <Button className="sm:ml-auto" onClick={() => setCreating(true)}>
          <Plus /> New organization
        </Button>
      </div>

      {organizations.isError && <ErrorAlert message={errorMessage(organizations.error)} />}
      {organizations.isPending ? (
        <Skeleton className="h-48" />
      ) : !organizations.data?.data.length ? (
        <Card>
          <EmptyState icon={<Building2 />} title="No organizations found" />
        </Card>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Short name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden sm:table-cell">Created</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {organizations.data.data.map((org) => (
                <TableRow key={org._id}>
                  <TableCell className="font-medium">{org.name}</TableCell>
                  <TableCell className="font-mono text-xs">{org.slug}</TableCell>
                  <TableCell>{org.status === "active" ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Suspended</Badge>}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(org.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${org.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          disabled={org.status !== "active"}
                          onSelect={() => {
                            switchOrganization(org._id);
                            navigate("/dashboard");
                          }}
                        >
                          <LogIn /> Work in this organization
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() =>
                            org.status === "active"
                              ? confirm({
                                  title: `Suspend ${org.name}?`,
                                  description: "Its users are signed out and cannot sign in until you reactivate it. No data is deleted.",
                                  confirmLabel: "Suspend organization",
                                  action: () => setStatus.mutateAsync({ id: org._id, status: "suspended" }),
                                })
                              : setStatus.mutate({ id: org._id, status: "active" })
                          }
                        >
                          {org.status === "active" ? "Suspend" : "Reactivate"}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination meta={organizations.data.meta} onPageChange={(next) => set({ page: next })} />
        </>
      )}
      <NewOrganizationDialog open={creating} onOpenChange={setCreating} />
      {dialog}
    </>
  );
};

const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

/** An organization always starts with its first admin (created together on the server). */
const NewOrganizationDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const queryClient = useQueryClient();
  const empty = { name: "", slug: "", contactEmail: "", adminName: "", adminEmail: "", adminPassword: "" };
  const [form, setForm] = useState(empty);
  const [slugTouched, setSlugTouched] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api.post("/organizations", {
        name: form.name.trim(),
        slug: form.slug,
        contactEmail: form.contactEmail || undefined,
        admin: { name: form.adminName.trim(), email: form.adminEmail, password: form.adminPassword },
      }),
    onSuccess: () => {
      toast.success(`${form.name} created with its first admin`);
      setForm(empty);
      setSlugTouched(false);
      onOpenChange(false);
      return queryClient.invalidateQueries({ queryKey: ["organizations"] });
    },
  });
  const errors = create.error instanceof ApiError ? create.error.fieldErrors : {};
  const valid = form.name.trim().length >= 2 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug) && form.adminName.trim().length >= 2 && form.adminEmail && form.adminPassword.length >= 8;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New organization" description="Creates the insurance company and its first organization admin.">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          {create.isError && !Object.keys(errors).length && <ErrorAlert message={errorMessage(create.error)} />}
          <Field id="o-name" label="Name" required error={errors.name}>
            <Input
              id="o-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value, slug: slugTouched ? form.slug : slugify(e.target.value) })}
              autoFocus
            />
          </Field>
          <Field id="o-slug" label="Short name (used for customer sign-up)" required error={errors.slug}>
            <Input
              id="o-slug"
              value={form.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setForm({ ...form, slug: e.target.value.toLowerCase() });
              }}
            />
          </Field>
          <Field id="o-contact" label="Contact email" error={errors.contactEmail}>
            <Input id="o-contact" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
          </Field>
          <fieldset className="grid gap-3 rounded-md border border-border p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">First admin</legend>
            <Field id="o-admin-name" label="Name" required error={errors["admin.name"]}>
              <Input id="o-admin-name" value={form.adminName} onChange={(e) => setForm({ ...form, adminName: e.target.value })} />
            </Field>
            <Field id="o-admin-email" label="Email" required error={errors["admin.email"]}>
              <Input id="o-admin-email" type="email" value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} />
            </Field>
            <Field id="o-admin-password" label="Temporary password" required error={errors["admin.password"]} hint="At least 8 characters.">
              <Input id="o-admin-password" type="password" autoComplete="new-password" value={form.adminPassword} onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} />
            </Field>
          </fieldset>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid} loading={create.isPending}>
              Create organization
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
