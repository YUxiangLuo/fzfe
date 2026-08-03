/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "path";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type { RenderResult } from "@testing-library/react";
import { MemoryRouter } from "react-router";

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);

const datasets = {
  getIndustries: mock(async () => ["测试行业"]),
  getCompanies: mock(async () => ["测试企业"]),
  getProducts: mock(async () => ["测试产品"]),
};

let experimentValue: any;

mock.module(r("../services/datasets.ts"), () => datasets);
mock.module(r("../hooks/useStepStartRecorder.ts"), () => ({
  useStepStartRecorder: () => {},
}));
mock.module(r("../shared/contexts/ConfirmContext.tsx"), () => ({
  useConfirm: () => ({ confirm: mock(async () => true) }),
}));
mock.module(r("../contexts/ExperimentContext.zustand.tsx"), () => ({
  useExperiment: () => experimentValue,
}));

const baseExperimentValue = () => ({
  state: {
    selected_industry: null,
    selected_company: null,
    selected_product: null,
    highest_completed_step: 0,
  },
  ui: {
    isSubmitting: false,
    salesDataError: null,
  },
  handleIndustryChange: mock(async () => {}),
  handleCompanyChange: mock(async () => {}),
  handleProductChange: mock(async () => {}),
  recordStepEvent: mock(async () => {}),
});

let view: RenderResult | null = null;

afterEach(() => {
  view?.unmount();
  view = null;
  mock.clearAllMocks();
});

const renderPage = async (component: React.ReactElement) => {
  await act(async () => {
    view = render(<MemoryRouter>{component}</MemoryRouter>);
  });
};

describe("student selection cards", () => {
  it("exposes the industry choice as a keyboard-operable button", async () => {
    experimentValue = baseExperimentValue();
    const modulePath = "./IndustrySelection?selection-accessibility-industry";
    const { default: IndustrySelection } = await import(modulePath) as typeof import("./IndustrySelection");

    await renderPage(<IndustrySelection />);
    const choice = await waitFor(() =>
      view!.getByRole("button", { name: "选择行业：测试行业" })
    );

    expect(choice.getAttribute("aria-pressed")).toBe("false");
    choice.focus();
    expect(document.activeElement).toBe(choice);
    fireEvent.click(choice);
    expect(choice.getAttribute("aria-pressed")).toBe("true");
  });

  it("exposes company and product choices as keyboard-operable buttons", async () => {
    experimentValue = {
      ...baseExperimentValue(),
      state: {
        ...baseExperimentValue().state,
        selected_industry: "测试行业",
      },
    };
    const companyModulePath = "./CompanySelection?selection-accessibility-company";
    const { default: CompanySelection } = await import(companyModulePath) as typeof import("./CompanySelection");

    await renderPage(<CompanySelection />);
    const companyChoice = await waitFor(() =>
      view!.getByRole("button", { name: "选择企业：测试企业" })
    );
    expect(companyChoice.getAttribute("aria-pressed")).toBe("false");

    view!.unmount();
    view = null;
    experimentValue = {
      ...baseExperimentValue(),
      state: {
        ...baseExperimentValue().state,
        selected_industry: "测试行业",
        selected_company: "测试企业",
      },
    };
    const productModulePath = "./ProductSelection?selection-accessibility-product";
    const { default: ProductSelection } = await import(productModulePath) as typeof import("./ProductSelection");

    await renderPage(<ProductSelection />);
    const productChoice = await waitFor(() =>
      view!.getByRole("button", { name: "选择产品：测试产品" })
    );
    expect(productChoice.getAttribute("aria-pressed")).toBe("false");
  });
});
