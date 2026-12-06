import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Search, Users } from "lucide-react";
import { ORGANIZATION_ROLES, ROLE_LABELS, type OrganizationRole } from "@claimhub/shared";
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
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

interface OrgUser {
  _id: string;
  name: string;
  email: string;
  role: OrganizationRole;
  isActive: boolean;
  lastLoginAt?: string;
}

/** People in the organization: add staff or customers, change roles, deactivate (users are never deleted). */
export const UsersPage = () => {
  const { user: me } = useAuth();
  const queryClient = useQueryClient();
  const { values, page, set } = useListParams(["role", "status"]);
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search);
  const [creating, setCreating] = useState(false);

  const users = useQuery({
    queryKey: ["users", page, values, debounced],
    queryFn: () =>
      api.page<OrgUser>("/users", {
        page,
        limit: 20,
        search: debounced || undefined,
        role: values.role || undefined,
        isActive: values.status ? String(values.status === "active") : undefined,
      }),
    placeholderData: keepPreviousData,
  });

  const update = useMutation({
    mutationFn: ({ id, ...patch }: { id: string; role?: OrganizationRole; isActive?: boolean }) => api.patch(`/users/${id}`, patch),
    onSuccess: () => {
      toast.success("User updated");
      return queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <>
      <PageHeader
        title="Users"
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> Add user
          </Button>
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
            placeholder="Search name or email…"
            aria-label="Search users"
            className="pl-9"
          />
        </div>
        <Select value={values.role} onChange={(e) => set({ role: e.target.value })} aria-label="Role" className="sm:w-48">
          <option value="">All roles</option>
          {ORGANIZATION_ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </Select>
        <Select value={values.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className="sm:w-40">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="inactive">Deactivated</option>
        </Select>
      </div>

      {users.isError && <ErrorAlert message={errorMessage(users.error)} />}
      {users.isPending ? (
        <Skeleton className="h-64" />
      ) : !users.data?.data.length ? (
        <Card>
          <EmptyState icon={<Users />} title="No users found" />
        </Card>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Last sign-in</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.data.map((person) => {
                const self = person._id === me?._id;
                return (
                  <TableRow key={person._id}>
                    <TableCell>
                      <p className="font-medium">
                        {person.name}
                        {self && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">{person.email}</p>
                    </TableCell>
                    <TableCell>
                      <Select
                        value={person.role}
                        onChange={(e) => update.mutate({ id: person._id, role: e.target.value as OrganizationRole })}
                        disabled={self}
                        aria-label={`Role of ${person.name}`}
                        className="w-44"
                      >
                        {ORGANIZATION_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABELS[role]}
                          </option>
                        ))}
                      </Select>
                    </TableCell>
                    <TableCell>{person.isActive ? <Badge tone="success">Active</Badge> : <Badge>Deactivated</Badge>}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{person.lastLoginAt ? formatDateTime(person.lastLoginAt) : "Never"}</TableCell>
                    <TableCell className="text-right">
                      {!self && (
                        <Button variant={person.isActive ? "ghost" : "outline"} size="sm" onClick={() => update.mutate({ id: person._id, isActive: !person.isActive })}>
                          {person.isActive ? "Deactivate" : "Reactivate"}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <Pagination meta={users.data.meta} onPageChange={(next) => set({ page: next })} />
        </>
      )}
      <NewUserDialog open={creating} onOpenChange={setCreating} />
    </>
  );
};

const NewUserDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "claims_officer" as OrganizationRole });
  const create = useMutation({
    mutationFn: () => api.post("/users", form),
    onSuccess: () => {
      toast.success(`${form.name} added`);
      setForm({ name: "", email: "", password: "", role: "claims_officer" });
      onOpenChange(false);
      return queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
  const fieldErrors = create.error && "fieldErrors" in create.error ? (create.error as { fieldErrors: Record<string, string> }).fieldErrors : {};

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add user" description="They sign in with this email and password.">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          {create.isError && !Object.keys(fieldErrors).length && <ErrorAlert message={errorMessage(create.error)} />}
          <Field id="u-name" label="Name" required error={fieldErrors.name}>
            <Input id="u-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </Field>
          <Field id="u-email" label="Email" required error={fieldErrors.email}>
            <Input id="u-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field id="u-password" label="Temporary password" required error={fieldErrors.password} hint="At least 8 characters.">
            <Input id="u-password" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <Field id="u-role" label="Role">
            <Select id="u-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as OrganizationRole })}>
              {ORGANIZATION_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.name || !form.email || form.password.length < 8} loading={create.isPending}>
              Add user
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
