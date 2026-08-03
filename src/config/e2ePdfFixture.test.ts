import { describe, expect, test } from "bun:test";
import {
  buildMinimalE2EPdf,
  MINIMAL_PDF_CONTENT,
} from "../../tests/e2e/setup/setup-utils";

interface PdfInspection {
  errors: string[];
  visibleText: string;
}

function inspectE2EPdfFixture(pdf: string): PdfInspection {
  const errors: string[] = [];

  if (!pdf.startsWith("%PDF-1.4\n")) errors.push("header");
  if (!pdf.includes("/Resources << /Font << /F1 4 0 R >> >>")) {
    errors.push("font resource");
  }
  if (!pdf.includes("/Subtype /Type1 /BaseFont /Helvetica")) {
    errors.push("Helvetica font");
  }

  const contentObjectNumber = pdf.match(/\/Contents (\d+) 0 R/)?.[1];
  const contentMatch = contentObjectNumber
    ? pdf.match(
        new RegExp(
          `${contentObjectNumber} 0 obj\\n<< \\/Length (\\d+) >>\\nstream\\n([\\s\\S]*?)\\nendstream\\nendobj`,
        ),
      )
    : null;
  let visibleText = "";
  if (!contentMatch) {
    errors.push("content stream");
  } else {
    const declaredLength = Number(contentMatch[1]);
    const content = contentMatch[2] ?? "";
    if (Buffer.byteLength(content, "utf8") !== declaredLength) {
      errors.push("stream length");
    }
    visibleText = Array.from(
      content.matchAll(
        /BT\s+\/F1\s+\d+(?:\.\d+)?\s+Tf\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+Td\s+\(((?:\\.|[^\\)])*)\)\s+Tj\s+ET/g,
      ),
      (match) => (match[1] ?? "").replace(/\\([\\()])/g, "$1"),
    ).join("\n");
    if (!/[A-Za-z0-9]/.test(visibleText)) errors.push("visible text");
  }

  const startXrefMatch = pdf.match(/startxref\n(\d+)\n%%EOF\n?$/);
  if (!startXrefMatch) {
    errors.push("startxref");
    return { errors, visibleText };
  }

  const xrefOffset = Number(startXrefMatch[1]);
  if (!Number.isSafeInteger(xrefOffset) || !pdf.startsWith("xref\n", xrefOffset)) {
    errors.push("startxref offset");
    return { errors, visibleText };
  }

  const xrefLines = pdf.slice(xrefOffset).split("\n");
  if (xrefLines[1] !== "0 6") errors.push("xref object count");
  if (xrefLines[2] !== "0000000000 65535 f ") errors.push("xref free entry");
  for (let objectNumber = 1; objectNumber <= 5; objectNumber += 1) {
    const offsetMatch = xrefLines[2 + objectNumber]?.match(/^(\d{10}) 00000 n $/);
    if (!offsetMatch) {
      errors.push(`xref entry ${objectNumber}`);
      continue;
    }
    const objectOffset = Number(offsetMatch[1]);
    if (!pdf.startsWith(`${objectNumber} 0 obj\n`, objectOffset)) {
      errors.push(`object offset ${objectNumber}`);
    }
  }

  return { errors, visibleText };
}

const LEGACY_BROKEN_PDF = `%PDF-1.1
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << >> >>
endobj
4 0 obj
<< /Length 44 >>
stream
BT /F1 12 Tf 36 96 Td (E2E fixture report) Tj ET
endstream
endobj
xref
0 5
0000000000 65535 f
0000000010 00000 n
0000000060 00000 n
0000000117 00000 n
0000000219 00000 n
trailer
<< /Root 1 0 R /Size 5 >>
startxref
324
%%EOF
`;

describe("E2E PDF fixture", () => {
  test("declares a real font and derives every byte-sensitive field", () => {
    const inspection = inspectE2EPdfFixture(MINIMAL_PDF_CONTENT);

    expect(inspection.errors).toEqual([]);
    expect(inspection.visibleText).toContain("E2E fixture report");
  });

  test("recomputes stream and xref offsets when visible content changes", () => {
    const pdf = buildMinimalE2EPdf([
      "Teacher report (submitted)",
      String.raw`Fixture path: C:\reports\graded.pdf`,
    ]);
    const inspection = inspectE2EPdfFixture(pdf);

    expect(inspection.errors).toEqual([]);
    expect(inspection.visibleText).toBe(
      "Teacher report (submitted)\n" + String.raw`Fixture path: C:\reports\graded.pdf`,
    );
  });

  test("detects font, length, text, startxref, and object-offset corruption", () => {
    const mutations = [
      {
        expectedError: "font resource",
        pdf: MINIMAL_PDF_CONTENT.replace(
          "/Resources << /Font << /F1 4 0 R >> >>",
          "/Resources << >>",
        ),
      },
      {
        expectedError: "stream length",
        pdf: MINIMAL_PDF_CONTENT.replace(/\/Length \d+/, "/Length 1"),
      },
      {
        expectedError: "visible text",
        pdf: MINIMAL_PDF_CONTENT.replace("/F1 12 Tf", "/F1 XX Tf"),
      },
      {
        expectedError: "startxref offset",
        pdf: MINIMAL_PDF_CONTENT.replace(/startxref\n\d+/, "startxref\n1"),
      },
      {
        expectedError: "object offset 1",
        pdf: MINIMAL_PDF_CONTENT.replace(/0000000009 00000 n /, "0000000010 00000 n "),
      },
    ];

    for (const mutation of mutations) {
      expect(inspectE2EPdfFixture(mutation.pdf).errors).toContain(
        mutation.expectedError,
      );
    }
  });

  test("rejects the previous fontless fixture with stale byte metadata", () => {
    const inspection = inspectE2EPdfFixture(LEGACY_BROKEN_PDF);

    expect(inspection.errors).toContain("header");
    expect(inspection.errors).toContain("font resource");
    expect(inspection.errors).toContain("Helvetica font");
    expect(inspection.errors).toContain("stream length");
    expect(inspection.errors).toContain("startxref offset");
  });
});
