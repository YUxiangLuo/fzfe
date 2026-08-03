/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from "bun:test";
import {
  getCompanies,
  getProductFieldOptions,
  getProductSalesData,
  getProducts,
} from "./datasets";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  mock.clearAllMocks();
});

describe("dataset route parameters", () => {
  it("keeps reserved characters inside their encoded path segment", async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    await getCompanies("行业/子类?2026");
    await getProducts("行业/子类?2026", "Company / R&D #1");
    await getProductSalesData(
      "行业/子类?2026",
      "Company / R&D #1",
      "Product/A?B#C",
    );

    expect(requestedUrls).toHaveLength(3);
    expect(requestedUrls[0]).toContain(
      "/datasets/industries/%E8%A1%8C%E4%B8%9A%2F%E5%AD%90%E7%B1%BB%3F2026/companies",
    );
    expect(requestedUrls[1]).toContain(
      "/companies/Company%20%2F%20R%26D%20%231/products",
    );
    expect(requestedUrls[2]).toContain(
      "/products/Product%2FA%3FB%23C/sales",
    );
  });

  it("encodes reserved characters for field metadata routes", async () => {
    let requestedUrl = "";
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({ data: { fields: ["销量"] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    await expect(
      getProductFieldOptions("制造/研发", "企业?甲", "产品#一"),
    ).resolves.toEqual(["销量"]);

    expect(requestedUrl).toContain(
      "/industries/%E5%88%B6%E9%80%A0%2F%E7%A0%94%E5%8F%91/companies/%E4%BC%81%E4%B8%9A%3F%E7%94%B2/products/%E4%BA%A7%E5%93%81%23%E4%B8%80/fields",
    );
  });
});
