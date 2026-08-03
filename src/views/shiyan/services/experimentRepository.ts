import {
  createExperimentState,
  getExperimentState,
  recordStepEvent,
  retryRejectedExperimentState,
  updateExperimentState,
} from "./experiment";
import type {
  ExperimentState,
} from "../store/experiment/types";

type StepEventType = "STARTED" | "COMPLETED";

type ExperimentRepositoryDependencies = {
  createExperimentState: typeof createExperimentState;
  retryRejectedExperimentState: typeof retryRejectedExperimentState;
  getExperimentState: typeof getExperimentState;
  updateExperimentState: typeof updateExperimentState;
  recordStepEvent: typeof recordStepEvent;
};

export interface ExperimentRepository {
  create: () => Promise<ExperimentState>;
  retryRejected: (rejectedReportId: number) => Promise<ExperimentState>;
  getActive: () => Promise<ExperimentState>;
  save: (
    experimentId: number,
    updates: Partial<ExperimentState>,
    expectedVersion: number,
  ) => Promise<ExperimentState>;
  recordStepEvent: (
    experimentId: number,
    stepOrder: number,
    eventType: StepEventType,
  ) => Promise<void>;
}

export const createExperimentRepository = (
  dependencies: ExperimentRepositoryDependencies = {
    createExperimentState,
    retryRejectedExperimentState,
    getExperimentState,
    updateExperimentState,
    recordStepEvent,
  },
): ExperimentRepository => ({
  create: async () => {
    return await dependencies.createExperimentState();
  },

  retryRejected: async (rejectedReportId) => {
    return await dependencies.retryRejectedExperimentState(rejectedReportId);
  },

  getActive: async () => {
    return await dependencies.getExperimentState();
  },

  save: async (experimentId, updates, expectedVersion) => {
    return await dependencies.updateExperimentState(experimentId, updates, expectedVersion);
  },

  recordStepEvent: async (experimentId, stepOrder, eventType) => {
    await dependencies.recordStepEvent(experimentId, stepOrder, eventType);
  },
});

export const experimentRepository: ExperimentRepository = createExperimentRepository();
