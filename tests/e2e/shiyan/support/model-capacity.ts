import { BACKEND_ORIGIN } from "./constants";

const HOLD_MS = 3_000;

export interface ModelCapacityHoldHandle {
  release: () => Promise<void>;
}

async function readModelCapacity(): Promise<number> {
  const response = await fetch(`${BACKEND_ORIGIN}/api/v1/runtime-info`);
  if (!response.ok) {
    throw new Error(`Failed to read model capacity: HTTP ${response.status}`);
  }
  const payload = await response.json() as {
    data?: { concurrency?: { maxConcurrentModelJobs?: unknown } };
    concurrency?: { maxConcurrentModelJobs?: unknown };
  };
  const capacity = Number((payload.data ?? payload).concurrency?.maxConcurrentModelJobs);
  if (!Number.isSafeInteger(capacity) || capacity <= 0 || capacity > 100) {
    throw new Error(`Invalid model capacity from runtime-info: ${String(capacity)}`);
  }
  return capacity;
}

async function readActiveModelOperations(): Promise<number> {
  const response = await fetch(`${BACKEND_ORIGIN}/api/v1/runtime-info`);
  if (!response.ok) return -1;
  const payload = await response.json() as {
    data?: { modelOperations?: { admission?: { active?: unknown } } };
    modelOperations?: { admission?: { active?: unknown } };
  };
  return Number((payload.data ?? payload).modelOperations?.admission?.active ?? -1);
}

async function waitForActiveModelOperations(expected: number) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (await readActiveModelOperations() === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${expected} active model operations`);
}

/** Saturates the single backend process through real authenticated HTTP work. */
export async function acquireAllModelCapacity(
  studentToken: string,
  requestedCapacity?: number,
): Promise<ModelCapacityHoldHandle> {
  const capacity = requestedCapacity ?? await readModelCapacity();
  if (!Number.isSafeInteger(capacity) || capacity <= 0 || capacity > 100) {
    throw new Error(`Model capacity must be an integer between 1 and 100, got ${String(capacity)}`);
  }

  // E2E-only hold requests use distinct synthetic execution keys. The route
  // authenticates the real student but intentionally does not require a DB row.
  const executionKeyBase = Date.now() * 100;
  const pendingHolds = Array.from({ length: capacity }, async (_, index) => {
    const response = await fetch(`${BACKEND_ORIGIN}/api/v1/e2e/model-lease/hold`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${studentToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        hold_ms: HOLD_MS,
        experiment_id: executionKeyBase + index,
      }),
    });
    if (!response.ok) {
      throw new Error(`Model capacity hold ${index + 1} failed: HTTP ${response.status} ${await response.text()}`);
    }
  });

  try {
    await waitForActiveModelOperations(capacity);
  } catch (error) {
    await Promise.allSettled(pendingHolds);
    throw error;
  }

  return {
    release: async () => {
      await Promise.all(pendingHolds);
    },
  };
}
