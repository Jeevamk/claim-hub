import { daysBetween, isIsoDate, rolesForStage, type ClaimContext, type WorkflowDefinition, type WorkflowState } from "@claimhub/shared";

interface PolicyFacts {
  status: string;
  startDate: string;
  endDate: string;
  sumInsured: number;
}

interface ProductFacts {
  insuranceType: string;
  coverage: { maxClaimAmount: number; deductible: number; claimWindowDays: number };
}

/**
 * Builds the variables that eligibility rules, business rules and workflow
 * routes read. One builder for all three keeps "claim.amount" meaning the
 * same thing everywhere.
 */
export const buildClaimContext = (input: {
  amount: number | null;
  incidentDate: string | null;
  filedDate: string;
  answers: Record<string, unknown>;
  policy: PolicyFacts;
  product: ProductFacts;
}): ClaimContext => ({
  claim: {
    amount: input.amount,
    incidentDate: input.incidentDate,
    filedDate: input.filedDate,
    daysSinceIncident: isIsoDate(input.incidentDate) ? daysBetween(input.incidentDate, input.filedDate) : null,
  },
  policy: {
    status: input.policy.status,
    startDate: input.policy.startDate,
    endDate: input.policy.endDate,
    sumInsured: input.policy.sumInsured,
  },
  product: {
    insuranceType: input.product.insuranceType,
    maxClaimAmount: input.product.coverage.maxClaimAmount,
    deductible: input.product.coverage.deductible,
    claimWindowDays: input.product.coverage.claimWindowDays,
  },
  answers: input.answers,
});

/** Adds the processing facts workflows may route on. */
export const withProcessingFacts = (
  context: ClaimContext,
  facts: { flags: string[]; priority: string; documentsPending: number; allDocumentsVerified: boolean },
) => ({ ...context, claim: { ...context.claim, ...facts } });

const HOUR = 3_600_000;

/** Denormalized fields derived from the workflow state: current stage, work queue roles, SLA timers. */
export const stageFields = (definition: WorkflowDefinition, state: WorkflowState) => {
  const stage = definition.stages.find((s) => s.key === state.stageKey);
  if (!stage) {
    return { currentStage: null, actionableRoles: [], dueAt: null, escalationDueAt: null };
  }

  const enteredAt = Date.parse(state.stageEnteredAt);
  return {
    currentStage: { key: stage.key, name: stage.name },
    actionableRoles: state.status === "in_review" ? rolesForStage(stage, state.escalated) : [],
    dueAt: stage.slaHours ? new Date(enteredAt + stage.slaHours * HOUR) : null,
    escalationDueAt: stage.escalation && !state.escalated ? new Date(enteredAt + stage.escalation.afterHours * HOUR) : null,
  };
};
