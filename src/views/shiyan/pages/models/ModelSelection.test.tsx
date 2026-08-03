/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "path";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);

mock.module(r("../../contexts/ExperimentContext.zustand.tsx"), () => ({
  useExperiment: () => ({
    state: {
      selected_base_models: ["moving_average"],
      moving_average_completed: false,
      exponential_smoothing_completed: false,
      arima_completed: false,
      lstm_completed: false,
    },
  }),
}));

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
};

describe("ModelSelection", () => {
  let view: ReturnType<typeof render> | null = null;

  afterEach(() => {
    view?.unmount();
    view = null;
    mock.clearAllMocks();
  });

  it("exposes each model card as a keyboard-operable button", async () => {
    const modulePath = "./ModelSelection?model-selection-accessibility";
    const { default: ModelSelection } = await import(modulePath) as typeof import("./ModelSelection");

    view = render(
      <MemoryRouter initialEntries={["/model/model-select"]}>
        <Routes>
          <Route
            path="/model/model-select"
            element={
              <>
                <ModelSelection />
                <LocationDisplay />
              </>
            }
          />
          <Route path="*" element={<LocationDisplay />} />
        </Routes>
      </MemoryRouter>,
    );

    const modelButton = view.getByRole("button", { name: "进入移动平均法" });
    modelButton.focus();
    expect(document.activeElement).toBe(modelButton);

    await act(async () => {
      fireEvent.click(modelButton);
    });

    expect(view.getByTestId("location").textContent).toBe(
      "/model/moving-average/intro",
    );
  });
});
