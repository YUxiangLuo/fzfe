/// <reference types="bun-types" />

import { describe, expect, it } from "bun:test";

const adminHtml = await Bun.file(
  new URL("../../../admin.html", import.meta.url),
).text();
const adminCss = await Bun.file(new URL("./admin.css", import.meta.url)).text();

describe("admin portal document semantics", () => {
  it("declares the page language as Simplified Chinese", () => {
    expect(adminHtml).toContain('<html lang="zh-CN">');
  });

  it("keeps empty table text on the accessible admin text palette", () => {
    expect(adminCss).toContain(".ant-table-placeholder > .ant-table-cell");
    expect(adminCss).toContain("color: #595959");
  });
});
