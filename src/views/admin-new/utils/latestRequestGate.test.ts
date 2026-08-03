/// <reference types="bun-types" />

import { describe, expect, it } from "bun:test";
import { createExclusiveActionGate, createLatestRequestGate } from "./latestRequestGate";

describe("createLatestRequestGate", () => {
  it("only lets the newest request publish", () => {
    const gate = createLatestRequestGate();
    const first = gate.begin();
    const second = gate.begin();

    expect(gate.isCurrent(first)).toBeFalse();
    expect(gate.isCurrent(second)).toBeTrue();
  });

  it("invalidates an outstanding request during effect cleanup", () => {
    const gate = createLatestRequestGate();
    const request = gate.begin();

    gate.invalidate();

    expect(gate.isCurrent(request)).toBeFalse();
  });
});

describe("createExclusiveActionGate", () => {
  it("rejects same-tick re-entry until the active mutation releases the lock", () => {
    const gate = createExclusiveActionGate();

    expect(gate.tryAcquire()).toBeTrue();
    expect(gate.isLocked()).toBeTrue();
    expect(gate.tryAcquire()).toBeFalse();

    gate.release();
    expect(gate.isLocked()).toBeFalse();
    expect(gate.tryAcquire()).toBeTrue();
  });
});
