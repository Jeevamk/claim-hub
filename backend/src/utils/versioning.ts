import mongoose, { type ClientSession, type Model, type Types } from "mongoose";
import { AppError } from "./AppError";

export interface DefinitionIssue {
  path: string;
  code: string;
  message: string;
}

export interface DefinitionAnalysis<TContent> {
  valid: boolean;
  /** Parsed content; absent when the JSON shape itself is broken */
  content?: TContent;
  issues: DefinitionIssue[];
}

interface ContainerShape {
  _id: Types.ObjectId;
  status: string;
  draft: { revision: number } & Record<string, unknown>;
  publishedRevision: number;
  latestVersion: number;
  latestVersionId: Types.ObjectId | null;
}

export interface VersionedResourceConfig<TContent> {
  /** "Form" / "Workflow": used in messages and error codes */
  label: string;
  /** Holds the editable draft and the pointer to the latest version */
  container: Model<any>;
  /** Insert-only collection of published versions */
  versions: Model<any>;
  /** Field on a version pointing back at its container, e.g. "formId" */
  ownerField: string;
  /** Name of the content field in the draft and in versions, e.g. "schema" */
  contentField: string;
  analyze(input: unknown): DefinitionAnalysis<TContent>;
  /** Extra checks before publishing, e.g. "does this break products using the form?" */
  beforePublish?(containerId: Types.ObjectId, content: TContent, session: ClientSession): Promise<void>;
}

/**
 * Draft + immutable versions, shared by forms and workflows so both follow
 * exactly the same rules:
 *  - one editable draft per resource, saved with optimistic concurrency
 *  - drafts may contain problems; publishing requires a clean analysis
 *  - publishing creates version N+1 and moves the pointer in one transaction
 *  - published versions are never modified (enforced by immutablePlugin)
 */
export const createVersionedResource = <TContent, TVersion = Record<string, unknown>>(
  config: VersionedResourceConfig<TContent>,
) => {
  const { label, container, versions, ownerField, contentField } = config;
  const upper = label.toUpperCase();
  const lower = label.toLowerCase();

  /** Problems are allowed in drafts, a broken JSON shape is not (the editor could not load it). */
  const parseDraft = (input: unknown): { content: TContent; issues: DefinitionIssue[] } => {
    const analysis = config.analyze(input);
    if (analysis.content === undefined) {
      throw new AppError(400, `INVALID_${upper}_DEFINITION`, `The ${lower} definition is malformed`, analysis.issues);
    }
    return { content: analysis.content, issues: analysis.issues };
  };

  /** Saves only if nobody else saved since the caller loaded the draft (atomic compare-and-set). */
  const saveDraft = async (id: string, input: unknown, revision: number, actorId: string) => {
    const { content, issues } = parseDraft(input);

    const saved = await container
      .findOneAndUpdate(
        { _id: id, "draft.revision": revision },
        {
          $set: { [`draft.${contentField}`]: content, "draft.updatedAt": new Date(), "draft.updatedBy": actorId },
          $inc: { "draft.revision": 1 },
        },
        { returnDocument: "after" },
      )
      .lean();

    if (!saved) {
      const current = await container.findById(id).select("draft.revision").lean<ContainerShape>();
      if (!current) throw AppError.notFound(`${label} not found`);
      throw new AppError(409, "REVISION_CONFLICT", `This ${lower} was changed by someone else. Reload it before saving.`, {
        currentRevision: current.draft.revision,
      });
    }
    return { [lower]: saved, issues };
  };

  const publish = async (id: string, input: { revision: number; changeNote?: string }, actorId: string): Promise<TVersion> =>
    mongoose.connection.transaction(async (session) => {
      const doc = await container.findById(id).session(session).lean<ContainerShape>();
      if (!doc) throw AppError.notFound(`${label} not found`);
      if (doc.status === "archived") throw AppError.unprocessable(`Archived ${lower}s cannot be published`);

      if (input.revision !== doc.draft.revision) {
        throw new AppError(409, "REVISION_CONFLICT", "The draft changed since you reviewed it. Reload before publishing.", {
          currentRevision: doc.draft.revision,
        });
      }
      if (doc.draft.revision === doc.publishedRevision) {
        throw new AppError(409, "NO_CHANGES", `No changes since version ${doc.latestVersion}`);
      }

      const analysis = config.analyze(doc.draft[contentField]);
      if (!analysis.valid || analysis.content === undefined) {
        throw new AppError(422, `${upper}_INVALID`, `Fix the ${lower}'s problems before publishing`, analysis.issues);
      }
      await config.beforePublish?.(doc._id, analysis.content, session);

      const version = doc.latestVersion + 1;
      const [created] = await versions.create(
        [{ [ownerField]: doc._id, version, [contentField]: analysis.content, changeNote: input.changeNote, publishedBy: actorId }],
        { session },
      );

      // Compare-and-set on latestVersion: a concurrent publish makes this match nothing
      const result = await container.updateOne(
        { _id: doc._id, latestVersion: doc.latestVersion },
        { $set: { latestVersion: version, latestVersionId: created._id, publishedRevision: doc.draft.revision } },
        { session },
      );
      if (result.modifiedCount !== 1) {
        throw new AppError(409, "PUBLISH_CONFLICT", "Another version was published at the same time. Reload and try again.");
      }
      return created.toJSON() as TVersion;
    });

  const listVersions = async (id: string) => {
    if (!(await container.exists({ _id: id }))) throw AppError.notFound(`${label} not found`);
    return versions.find({ [ownerField]: id }).select(`-${contentField}`).sort({ version: -1 }).lean();
  };

  const getVersion = async (id: string, version: number) => {
    const found = await versions.findOne({ [ownerField]: id, version }).lean<TVersion>();
    if (!found) throw AppError.notFound(`${label} version not found`);
    return found;
  };

  /** The version new claims are pinned to. */
  const getLatestVersion = async (id: Types.ObjectId | string) => {
    const doc = await container.findById(id).select("latestVersionId").lean<ContainerShape>();
    if (!doc?.latestVersionId) return null;
    return versions.findById(doc.latestVersionId).lean<TVersion>();
  };

  return { parseDraft, saveDraft, publish, listVersions, getVersion, getLatestVersion };
};
