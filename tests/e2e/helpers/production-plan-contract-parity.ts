/**
 * Canonical cases for the production-plan contract that both repositories
 * implement independently.
 *
 * `fzfe/src/views/shiyan/utils/productionPlanContract.ts` and
 * `fzbe/src/modules/experiments/experiments.schema.ts` each carry their own
 * copy of the period bounds, the service-level/Z pairs, the MPS row shape and
 * the whole per-period MPS replay. The repositories cannot import from each
 * other, so nothing stops the two copies from drifting — and they already had:
 * the backend grandfathered a single-period completed v1 plan while the client
 * still demanded two periods, so the client called an experiment invalid that
 * the server served happily.
 *
 * `assertProductionPlanContractsAgree` runs on every E2E invocation (see
 * `tests/e2e/run.ts`) so a one-sided edit fails fast instead of surfacing as a
 * student hitting a generic 400 on save.
 */

import { PRODUCTION_FORECAST_PERIODS_MIN } from '../../../src/views/shiyan/utils/productionPlanContract';

const prediction = (value: number) => ({
  prediction: value,
  std_dev: 10,
  upper_error_p99: 24,
  uncertainty_source: 'empirical',
  calibration_mean_error: 1,
  calibration_count: 8,
  interval_lower: value - 20,
  interval_upper: value + 20,
  interval_level: 0.95,
  interval_kind: 'empirical_residual_quantile',
  coverage_claim: 'none',
});

type PlanSnapshot = Record<string, unknown>;

/** A complete, formula-consistent two-period plan under the current contract. */
export const buildValidProductionPlan = (): PlanSnapshot => ({
  experiment_id: 990001,
  student_id: 20240001,
  status: 'In Progress',
  selected_best_model: 'ma',
  production_plan_completed: true,
  production_forecast_periods: 2,
  production_initial_inventory: 0,
  production_target_service_level: 0.95,
  production_safety_stock_z_score: 1.65,
  production_forecast_results: [prediction(100), prediction(110)],
  production_forecast_evidence: 'frontend-opaque-parity-evidence',
  production_mps_table: [
    {
      period: 1,
      period_label: '期 1',
      demand_forecast: 100,
      safety_stock: 0,
      forecast_quantity: 100,
      planned_production: 100,
      beginning_inventory: 0,
      production_output: 100,
      ending_inventory: 0,
      stockout: 0,
      service_level: 1,
    },
    {
      period: 2,
      period_label: '期 2',
      demand_forecast: 110,
      safety_stock: 17,
      forecast_quantity: 127,
      planned_production: 127,
      beginning_inventory: 0,
      production_output: 100,
      ending_inventory: 0,
      stockout: 10,
      service_level: 1 - (10 / 110),
    },
  ],
  production_capacity_mode: 'scenario',
  production_capacity_scenario: 'normal',
  // Loads are 100 and 110 + round(1.65 * 10) = 127; their rounded mean is 114.
  production_capacity: 114,
  production_custom_capacity: null,
});

const stripIntervals = (point: Record<string, unknown>) => {
  const {
    interval_lower: _lower,
    interval_upper: _upper,
    interval_level: _level,
    interval_kind: _kind,
    coverage_claim: _claim,
    ...legacy
  } = point;
  return legacy;
};

const withPlan = (mutate: (plan: PlanSnapshot) => void): PlanSnapshot => {
  const plan = buildValidProductionPlan();
  mutate(plan);
  return plan;
};

const mutateMpsRow = (
  index: number,
  field: string,
  value: number,
): PlanSnapshot => withPlan((plan) => {
  const rows = (plan.production_mps_table as Record<string, unknown>[]).map(
    (row) => ({ ...row }),
  );
  rows[index]![field] = value;
  plan.production_mps_table = rows;
});

export interface ProductionPlanParityCase {
  name: string;
  /**
   * Which client-side read mode the case represents. The backend derives the
   * same distinction from `status` + the persisted forecast version, so the
   * pairing itself is part of the contract under test.
   */
  mode: 'current-write' | 'historical-read';
  snapshot: PlanSnapshot;
  /** true when both implementations must consider the plan complete/valid. */
  valid: boolean;
}

/**
 * Every case keeps `production_plan_completed: true`. The two functions
 * deliberately disagree on an incomplete plan — the backend treats "not
 * completed" as nothing to validate (null), the client reports it as a reason
 * the plan is not usable — so that state is out of scope here.
 */
export const PRODUCTION_PLAN_PARITY_CASES: ProductionPlanParityCase[] = [
  {
    name: 'complete formula-consistent v2 plan',
    mode: 'current-write',
    snapshot: buildValidProductionPlan(),
    valid: true,
  },

  // ---- period bounds -------------------------------------------------------
  {
    name: 'period count below the minimum',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_forecast_periods = 1;
      plan.production_forecast_results = [prediction(100)];
      plan.production_mps_table = [
        (plan.production_mps_table as unknown[])[0],
      ];
    }),
    valid: false,
  },
  {
    name: 'period count above the maximum',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_forecast_periods = 13;
    }),
    valid: false,
  },
  {
    name: 'period count disagrees with the forecast length',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_forecast_periods = 3;
    }),
    valid: false,
  },

  // ---- service level / Z pairing -------------------------------------------
  {
    name: 'supported 90% service level pairing',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_target_service_level = 0.9;
      plan.production_safety_stock_z_score = 1.28;
      const rows = (plan.production_mps_table as Record<string, unknown>[])
        .map((row) => ({ ...row }));
      rows[1]!.safety_stock = 13;
      rows[1]!.forecast_quantity = 123;
      rows[1]!.planned_production = 123;
      plan.production_mps_table = rows;
      // Loads are now 100 and 123; JavaScript/server Math.round(111.5) = 112.
      plan.production_capacity = 112;
    }),
    valid: true,
  },
  {
    name: 'two-sided Z value for a one-sided service level',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_safety_stock_z_score = 1.96;
    }),
    valid: false,
  },

  // ---- MPS replay ----------------------------------------------------------
  {
    name: 'safety stock off by one',
    mode: 'current-write',
    snapshot: mutateMpsRow(1, 'safety_stock', 18),
    valid: false,
  },
  {
    name: 'planned production off by one',
    mode: 'current-write',
    snapshot: mutateMpsRow(1, 'planned_production', 128),
    valid: false,
  },
  {
    name: 'production output ignores the capacity clamp',
    mode: 'current-write',
    snapshot: mutateMpsRow(1, 'production_output', 120),
    valid: false,
  },
  {
    name: 'stockout inconsistent with demand and supply',
    mode: 'current-write',
    snapshot: mutateMpsRow(1, 'stockout', 0),
    valid: false,
  },
  {
    name: 'service level inconsistent with stockout',
    mode: 'current-write',
    snapshot: mutateMpsRow(1, 'service_level', 1),
    valid: false,
  },
  {
    name: 'first period must not carry safety stock',
    mode: 'current-write',
    snapshot: mutateMpsRow(0, 'safety_stock', 5),
    valid: false,
  },
  {
    name: 'MPS period label out of sequence',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      const rows = (plan.production_mps_table as Record<string, unknown>[])
        .map((row) => ({ ...row }));
      rows[1]!.period_label = '期 3';
      plan.production_mps_table = rows;
    }),
    valid: false,
  },

  // ---- inventory and capacity ---------------------------------------------
  {
    name: 'negative initial inventory',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_initial_inventory = -1;
    }),
    valid: false,
  },
  {
    name: 'unknown capacity mode',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_capacity_mode = 'unlimited';
    }),
    valid: false,
  },
  {
    name: 'scenario mode without a valid scenario',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_capacity_scenario = 'enormous';
    }),
    valid: false,
  },
  {
    name: 'scenario capacity does not match the selected scenario',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_capacity = 120;
    }),
    valid: false,
  },
  {
    name: 'deprecated automatic capacity on an active plan',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_capacity_mode = 'auto';
      plan.production_capacity_scenario = null;
    }),
    valid: false,
  },
  {
    name: 'custom mode whose custom capacity disagrees with capacity',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_capacity_mode = 'custom';
      plan.production_capacity_scenario = null;
      plan.production_custom_capacity = 130;
    }),
    valid: false,
  },

  // ---- v1 compatibility ----------------------------------------------------
  {
    name: 'completed v1 plan read as history',
    mode: 'historical-read',
    snapshot: withPlan((plan) => {
      plan.status = 'Completed';
      delete plan.production_forecast_evidence;
      plan.production_forecast_results =
        (plan.production_forecast_results as Record<string, unknown>[])
          .map(stripIntervals);
    }),
    valid: true,
  },
  {
    name: 'single-period completed v1 plan read as history',
    mode: 'historical-read',
    snapshot: withPlan((plan) => {
      plan.status = 'Completed';
      delete plan.production_forecast_evidence;
      plan.production_forecast_periods = 1;
      plan.production_forecast_results = [stripIntervals(prediction(100))];
      plan.production_mps_table = [
        (plan.production_mps_table as unknown[])[0],
      ];
    }),
    valid: true,
  },
  {
    name: 'complete v1 plan on an active draft is transitionally writable',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      delete plan.production_forecast_evidence;
      plan.production_forecast_results =
        (plan.production_forecast_results as Record<string, unknown>[])
          .map(stripIntervals);
    }),
    valid: true,
  },
  {
    name: 'v1 plan mixed with a v2 evidence token',
    mode: 'current-write',
    snapshot: withPlan((plan) => {
      plan.production_forecast_results =
        (plan.production_forecast_results as Record<string, unknown>[])
          .map(stripIntervals);
    }),
    valid: false,
  },
  // The v1 cases above all carry a formula-consistent MPS table, which is why
  // they missed a real disagreement: the backend skips the per-period replay
  // entirely for a completed v1 record, while the client used to run it. A
  // legacy plan computed under an older formula was therefore valid on the
  // server and invalid on the client.
  {
    name: 'completed v1 plan whose MPS predates the current formula',
    mode: 'historical-read',
    snapshot: withPlan((plan) => {
      plan.status = 'Completed';
      delete plan.production_forecast_evidence;
      plan.production_forecast_results =
        (plan.production_forecast_results as Record<string, unknown>[])
          .map(stripIntervals);
      const rows = (plan.production_mps_table as Record<string, unknown>[])
        .map((row) => ({ ...row }));
      // An older rule charged safety stock in period 1 as well.
      rows[0]!.safety_stock = 17;
      rows[0]!.planned_production = 117;
      plan.production_mps_table = rows;
    }),
    valid: true,
  },
  {
    name: 'active v2 draft still has its MPS replayed',
    mode: 'current-write',
    snapshot: mutateMpsRow(0, 'safety_stock', 17),
    valid: false,
  },

  {
    name: 'partially populated interval tuple is never valid',
    mode: 'historical-read',
    snapshot: withPlan((plan) => {
      plan.status = 'Completed';
      plan.production_forecast_results =
        (plan.production_forecast_results as Record<string, unknown>[])
          .map((point) => {
            const { coverage_claim: _claim, ...partial } = point;
            return partial;
          });
    }),
    valid: false,
  },
];

type BackendPlanValidator = (
  snapshot: Record<string, unknown>,
  options?: { allowLegacyV1Write?: boolean },
) => string | null;
type BackendEvidenceIssuer = (input: {
  experiment_id: number;
  student_id: number;
  model_type: 'ma';
  run_id: string;
  production_revision: string;
  forecast_steps: number;
  forecasts: unknown;
}) => string;

/**
 * Fails when the backend would accept or reject a plan differently from the
 * client. Mirrors `assertDisposableDatabaseGuardsAgree`.
 */
export async function assertProductionPlanContractsAgree(
  backendDir: string,
): Promise<void> {
  const schemaPath = `${backendDir}/src/modules/experiments/experiments.schema.ts`;
  const evidencePath = `${backendDir}/src/modules/experiments/production-forecast-evidence.ts`;
  let backendValidate: BackendPlanValidator;
  let issueBackendEvidence: BackendEvidenceIssuer;
  try {
    ({ getCompletedProductionPlanValidationError: backendValidate } =
      await import(schemaPath));
    ({ issueProductionForecastEvidence: issueBackendEvidence } =
      await import(evidencePath));
  } catch (error) {
    throw new Error(
      `Cannot load the backend production-plan contract at ${schemaPath}: `
      + `${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const { getCompletedProductionPlanError: frontendValidate } =
    await import('../../../src/views/shiyan/utils/productionPlanContract');

  const disagreements: string[] = [];
  for (const parityCase of PRODUCTION_PLAN_PARITY_CASES) {
    const frontendError = frontendValidate(parityCase.snapshot, parityCase.mode);
    const backendSnapshot = { ...parityCase.snapshot };
    const forecasts = backendSnapshot.production_forecast_results;
    const periods = backendSnapshot.production_forecast_periods;
    const isCurrentV2 = parityCase.mode === 'current-write'
      && Array.isArray(forecasts)
      && forecasts.length > 0
      && forecasts.every((point) => typeof point === 'object'
        && point !== null
        && Object.prototype.hasOwnProperty.call(point, 'interval_lower'));
    // Sign every structurally current case whose horizon fits the evidence
    // protocol. This keeps formula failures attributable to the formula under
    // test instead of letting a missing-token error mask a frontend/backend
    // drift. Invalid horizon cases remain invalid before evidence is relevant.
    if (
      isCurrentV2
      && typeof periods === 'number'
      && Number.isInteger(periods)
      && periods >= PRODUCTION_FORECAST_PERIODS_MIN
      && periods <= 12
    ) {
      backendSnapshot.production_forecast_evidence = issueBackendEvidence({
        experiment_id: Number(backendSnapshot.experiment_id),
        student_id: Number(backendSnapshot.student_id),
        model_type: 'ma',
        run_id: 'production-plan-parity-run',
        production_revision: 'production-plan-parity-revision',
        forecast_steps: periods,
        forecasts,
      });
    }
    const backendError = backendValidate(
      backendSnapshot,
      parityCase.mode === 'current-write'
        ? { allowLegacyV1Write: true }
        : undefined,
    );
    const frontendValid = frontendError === null;
    const backendValid = backendError === null;

    if (frontendValid !== parityCase.valid) {
      disagreements.push(
        `${parityCase.name}: client says ${frontendValid ? 'valid' : 'invalid'}, `
        + `the case table expects ${parityCase.valid ? 'valid' : 'invalid'}`
        + (frontendError ? ` (client: ${frontendError})` : ''),
      );
    }
    if (backendValid !== parityCase.valid) {
      disagreements.push(
        `${parityCase.name}: backend says ${backendValid ? 'valid' : 'invalid'}, `
        + `the case table expects ${parityCase.valid ? 'valid' : 'invalid'}`
        + (backendError ? ` (backend: ${backendError})` : ''),
      );
    }
  }

  if (disagreements.length > 0) {
    throw new Error(
      'Production-plan contracts disagree between the repositories. Align '
      + `${schemaPath} with src/views/shiyan/utils/productionPlanContract.ts `
      + 'and update tests/e2e/helpers/production-plan-contract-parity.ts:\n  '
      + disagreements.join('\n  '),
    );
  }
}
