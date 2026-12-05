import type { QueryFilter } from "mongoose";
import {
  analyzeWorkflow,
  simulateWorkflow,
  type WorkflowDefinition,
  type WorkflowDefinitionInput,
} from "@claimhub/shared";
import { AppError } from "../../utils/AppError";
import { escapeRegex, pageMeta } from "../../utils/pagination";
import { createVersionedResource } from "../../utils/versioning";
import { Workflow, WorkflowVersion, type WorkflowDoc, type WorkflowVersionDoc } from "./workflow.model";
import type {
  CreateWorkflowInput,
  ListWorkflowsQuery,
  PublishWorkflowInput,
  SaveWorkflowDraftInput,
  SimulateInput,
  UpdateWorkflowInput,
} from "./workflow.validation";

/** A one-stage starting point for the editor: an officer approves or rejects. */
export const STARTER_DEFINITION: WorkflowDefinitionInput = {
  entry: [{ to: "review" }],
  stages: [
    {
      key: "review",
      name: "Claims officer review",
      assigneeRoles: ["claims_officer"],
      onApprove: [{ to: "approved" }],
      slaHours: 72,
    },
  ],
};

const versioning = createVersionedResource<WorkflowDefinition, WorkflowVersionDoc>({
  label: "Workflow",
  container: Workflow,
  versions: WorkflowVersion,
  ownerField: "workflowId",
  contentField: "definition",
  analyze: (input) => {
    const analysis = analyzeWorkflow(input);
    return { valid: analysis.valid, content: analysis.definition, issues: analysis.issues };
  },
});

const unpublishedChanges = <T extends { draft: { revision: number }; publishedRevision: number }>(workflow: T) => ({
  ...workflow,
  hasUnpublishedChanges: workflow.draft.revision !== workflow.publishedRevision,
});

export const createWorkflow = async (input: CreateWorkflowInput, actorId: string) => {
  const { content, issues } = versioning.parseDraft(input.definition ?? STARTER_DEFINITION);
  const workflow = await Workflow.create({
    name: input.name,
    description: input.description,
    draft: { definition: content, revision: 1, updatedBy: actorId, updatedAt: new Date() },
    createdBy: actorId,
  });
  return { workflow: workflow.toJSON(), issues };
};

export const listWorkflows = async (query: ListWorkflowsQuery) => {
  const filter: QueryFilter<WorkflowDoc> = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");

  const [workflows, total] = await Promise.all([
    Workflow.find(filter)
      .select("-draft.definition")
      .sort(query.sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Workflow.countDocuments(filter),
  ]);
  return { items: workflows.map(unpublishedChanges), meta: pageMeta(query.page, query.limit, total) };
};

export const getWorkflow = async (id: string) => {
  const workflow = await Workflow.findById(id).lean();
  if (!workflow) throw AppError.notFound("Workflow not found");
  return { workflow: unpublishedChanges(workflow), issues: analyzeWorkflow(workflow.draft.definition).issues };
};

export const updateWorkflow = async (id: string, input: UpdateWorkflowInput) => {
  const workflow = await Workflow.findByIdAndUpdate(id, input, { returnDocument: "after", runValidators: true })
    .select("-draft.definition")
    .lean();
  if (!workflow) throw AppError.notFound("Workflow not found");
  return workflow;
};

export const saveDraft = (id: string, input: SaveWorkflowDraftInput, actorId: string) =>
  versioning.saveDraft(id, input.definition, input.revision, actorId);

export const publishWorkflow = (id: string, input: PublishWorkflowInput, actorId: string) =>
  versioning.publish(id, input, actorId);

export const listVersions = (id: string) => versioning.listVersions(id);

export const getVersion = (id: string, version: number) => versioning.getVersion(id, version);

export const getLatestVersion = (id: Parameters<typeof versioning.getLatestVersion>[0]) => versioning.getLatestVersion(id);

/**
 * Runs a sample claim through the current DRAFT, so admins can test routing
 * conditions before publishing. Only a structurally valid, loop-free draft can be simulated.
 */
export const simulateDraft = async (id: string, input: SimulateInput) => {
  const workflow = await Workflow.findById(id).select("draft").lean();
  if (!workflow) throw AppError.notFound("Workflow not found");

  const analysis = analyzeWorkflow(workflow.draft.definition);
  if (!analysis.valid) {
    throw new AppError(422, "WORKFLOW_INVALID", "Fix the workflow's problems before simulating", analysis.issues);
  }
  return simulateWorkflow(analysis.definition, input.context);
};
