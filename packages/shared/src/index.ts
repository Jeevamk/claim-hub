// Expressions: the safe rule language used by forms, workflows and business rules
export * from "./expressions/types";
export { evaluateExpression, objectResolver, type Resolver, type EvaluateOptions } from "./expressions/evaluate";
export { validateExpression, collectReferences, type ExpressionIssue, type ExpressionReferences } from "./expressions/validate";
export { OPERATOR_SPECS, isTruthy, isEmptyValue } from "./expressions/operators";

// Forms: definition, static analysis and runtime
export * from "./forms/schema";
export { analyzeFormSchema, type SchemaIssue, type SchemaAnalysis } from "./forms/analyze";
export { buildFieldIndex, type FieldIndex, type IndexedField } from "./forms/fieldIndex";
export {
  FormRuntime,
  FormCycleError,
  validateSubmission,
  type FieldError,
  type FormEngineOptions,
  type SubmissionResult,
  type ValidationMode,
} from "./forms/engine";

// Claim context: variables and helpers for product, workflow and business rules
export * from "./rules/claimContext";

// Workflows: definition, static analysis and the approval state machine
export * from "./workflows/schema";
export { analyzeWorkflow, type WorkflowIssue, type WorkflowAnalysis } from "./workflows/analyze";
export * from "./workflows/engine";

export { isIsoDate, toIsoDate, daysBetween, addDays } from "./dates";

// Role and permission names (the role → permission matrix stays on the server)
export * from "./auth";
