/// <reference types="bun-types" />

import { describe, expect, it } from "bun:test";
import type { ExperimentState } from "../store/experiment/types";
import {
  getModelSubrouteRedirectPath,
  hasCompletedAllSelectedBaseModels,
} from "./modelRouteGuards";

const progressState = (
  overrides: Partial<ExperimentState> = {},
): Pick<
  ExperimentState,
  | "selected_base_models"
  | "selected_ensemble_models"
  | "moving_average_completed"
  | "exponential_smoothing_completed"
  | "arima_completed"
  | "lstm_completed"
> => ({
  selected_base_models: ["moving_average", "exponential_smoothing"],
  selected_ensemble_models: ["weighted_ensemble"],
  moving_average_completed: true,
  exponential_smoothing_completed: true,
  arima_completed: false,
  lstm_completed: false,
  ...overrides,
});

describe("model subroute guards", () => {
  it("requires at least two selected and completed base models before ensemble pages", () => {
    const incomplete = progressState({ exponential_smoothing_completed: false });

    expect(hasCompletedAllSelectedBaseModels(incomplete)).toBe(false);
    expect(getModelSubrouteRedirectPath("/model/ensemble-intro", incomplete))
      .toBe("/model/model-select");
    expect(getModelSubrouteRedirectPath("/model/weighted-ensemble/intro", incomplete))
      .toBe("/model/model-select");

    const missingSelection = progressState({
      selected_base_models: [],
      selected_ensemble_models: [],
    });
    expect(getModelSubrouteRedirectPath("/model/ensemble-intro", missingSelection))
      .toBe("/model/model-intro");
  });

  it("allows ensemble introduction only after all selected base models complete", () => {
    const complete = progressState();

    expect(hasCompletedAllSelectedBaseModels(complete)).toBe(true);
    expect(getModelSubrouteRedirectPath("/model/ensemble-intro", complete)).toBeNull();
  });

  it("requires a saved ensemble selection before ensemble training routes", () => {
    const noEnsembleSelection = progressState({ selected_ensemble_models: [] });
    expect(getModelSubrouteRedirectPath("/model/ensemble-select", noEnsembleSelection))
      .toBe("/model/ensemble-intro");
    expect(getModelSubrouteRedirectPath("/model/weighted-ensemble/results", noEnsembleSelection))
      .toBe("/model/ensemble-intro");

    expect(getModelSubrouteRedirectPath("/model/weighted-ensemble/results", progressState()))
      .toBeNull();
    expect(getModelSubrouteRedirectPath("/model/boosting-ensemble/intro", progressState()))
      .toBe("/model/ensemble-select");
  });

  it("prevents deep links to base models that were not selected", () => {
    expect(getModelSubrouteRedirectPath("/model/arima/intro", progressState()))
      .toBe("/model/model-select");
    expect(getModelSubrouteRedirectPath("/model/moving-average/results", progressState()))
      .toBeNull();
    expect(getModelSubrouteRedirectPath("/model/model-select", progressState({
      selected_base_models: [],
    }))).toBe("/model/model-intro");
  });

  it("redirects unknown nested model routes instead of rendering an empty model shell", () => {
    expect(getModelSubrouteRedirectPath("/model/definitely-missing", progressState()))
      .toBe("/model/scenario");
    expect(getModelSubrouteRedirectPath("/model/moving-average/results", progressState()))
      .toBeNull();
  });
});
