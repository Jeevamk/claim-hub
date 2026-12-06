import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { GitBranch, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState, ErrorAlert, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useListParams } from "@/hooks/useListParams";
import { errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { useCreateWorkflow, useWorkflows } from "./api";

export const WorkflowsListPage = () => {
  const navigate = useNavigate();
  const { page, set } = useListParams([]);
  const workflows = useWorkflows({ page });
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Workflows"
        description="Approval workflows decide who reviews a claim, in what order, and when it is approved."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New workflow
          </Button>
        }
      />
      {workflows.isError && <ErrorAlert message={errorMessage(workflows.error)} />}
      {workflows.isPending ? (
        <Skeleton className="h-48" />
      ) : !workflows.data?.data.length ? (
        <Card>
          <EmptyState icon={<GitBranch />} title="No workflows yet" description="Create one, add stages and routes, then publish it." />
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
              {workflows.data.data.map((workflow) => (
                <TableRow key={workflow._id} className="cursor-pointer" onClick={() => navigate(`/workflows/${workflow._id}`)}>
                  <TableCell className="font-medium">
                    <Link to={`/workflows/${workflow._id}`} onClick={(e) => e.stopPropagation()} className="hover:text-primary hover:underline">
                      {workflow.name}
                    </Link>
                    {workflow.description && <p className="max-w-md truncate text-xs font-normal text-muted-foreground">{workflow.description}</p>}
                  </TableCell>
                  <TableCell>{workflow.latestVersion ? <Badge tone="primary">v{workflow.latestVersion}</Badge> : <span className="text-muted-foreground">Never</span>}</TableCell>
                  <TableCell>{workflow.hasUnpublishedChanges ? <Badge tone="info">Unpublished changes</Badge> : <span className="text-muted-foreground">Up to date</span>}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(workflow.draft.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination meta={workflows.data.meta} onPageChange={(next) => set({ page: next })} />
        </>
      )}
      <NewWorkflowDialog open={creating} onOpenChange={setCreating} onCreated={(id) => navigate(`/workflows/${id}`)} />
    </>
  );
};

const NewWorkflowDialog = ({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: (id: string) => void }) => {
  const create = useCreateWorkflow();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New workflow" description="It starts with one officer review stage that you can build on.">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate({ name: name.trim(), description: description.trim() || undefined }, { onSuccess: (result) => onCreated(result.workflow._id) });
          }}
        >
          {create.isError && <ErrorAlert message={errorMessage(create.error)} />}
          <Field id="workflow-name" label="Name" required>
            <Input id="workflow-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Motor approval" autoFocus />
          </Field>
          <Field id="workflow-description" label="Description">
            <Textarea id="workflow-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={name.trim().length < 2} loading={create.isPending}>
              Create and open
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
