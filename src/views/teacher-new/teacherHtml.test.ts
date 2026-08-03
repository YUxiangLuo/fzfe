/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

const teacherHtml = await Bun.file(
  new URL("../../../teacher.html", import.meta.url),
).text();

describe("teacher portal static title", () => {
  test("uses a neutral title before the authenticated role is available", () => {
    expect(teacherHtml).toContain(
      "<title>面向企业的需求预测与生产计划决策虚拟仿真系统--教学端</title>",
    );
    expect(teacherHtml).not.toContain("--教师端</title>");
    expect(teacherHtml).not.toContain("--助教端</title>");
  });
});
