import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { FileStack, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDebouncedValue, useListParams } from "@/hooks/useListParams";
import { errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useCreateForm, useForms } from "./api";

export const FormsListPage = () => {
  const navigate = useNavigate();
  const { values, page, set } = useListParams(["search"]);
  const [search, setSearch] = useState(values.search);
  const debounced = useDebouncedValue(search);
  const forms = useForms({ page, search: debounced || undefined });
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Forms"
        description="Claim forms are built here and attached to products. Published versions never change."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New form
          </Button>
        }
      />
      <div className="relative mb-4 max-w-80">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            set({ page: null });
          }}
          placeholder="Search forms…"
          aria-label="Search forms"
          className="pl-9"
        />
      </div>

      {forms.isError && <ErrorAlert message={errorMessage(forms.error)} />}
      {forms.isPending ? (
        <Skeleton className="h-48" />
      ) : !forms.data?.data.length ? (
        <Card>
          <EmptyState icon={<FileStack />} title="No forms yet" description="Create a form, add fields by dragging them in, then publish it." />
        </Card>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Published</TableHead>
                <TableHead>Draft</TableHead>
                <TableHead className="hidden sm:table-cell">Last edited</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forms.data.data.map((form) => (
                <TableRow key={form._id} className="cursor-pointer" onClick={() => navigate(`/forms/${form._id}`)}>
                  <TableCell className="font-medium">
                    <Link to={`/forms/${form._id}`} onClick={(e) => e.stopPropagation()} className="hover:text-primary hover:underline">
                      {form.name}
                    </Link>
                    {form.status === "archived" && <Badge className="ml-2">Archived</Badge>}
                  </TableCell>
                  <TableCell>{form.latestVersion ? <Badge tone="primary">v{form.latestVersion}</Badge> : <span className="text-muted-foreground">Never</span>}</TableCell>
                  <TableCell>{form.hasUnpublishedChanges ? <Badge tone="info">Unpublished changes</Badge> : <span className="text-muted-foreground">Up to date</span>}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(form.draft.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination meta={forms.data.meta} onPageChange={(next) => set({ page: next })} />
        </>
      )}

      <NewFormDialog open={creating} onOpenChange={setCreating} onCreated={(id) => navigate(`/forms/${id}`)} />
    </>
  );
};

const NewFormDialog = ({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: (id: string) => void }) => {
  const create = useCreateForm();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New form">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate({ name: name.trim(), description: description.trim() || undefined }, { onSuccess: (result) => onCreated(result.form._id) });
          }}
        >
          {create.isError && <ErrorAlert message={errorMessage(create.error)} />}
          <Field id="form-name" label="Name" required>
            <Input id="form-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Motor claim" autoFocus />
          </Field>
          <Field id="form-description" label="Description">
            <Textarea id="form-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={name.trim().length < 2} loading={create.isPending}>
              Create and open builder
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
