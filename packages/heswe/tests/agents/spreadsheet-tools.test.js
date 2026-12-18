import { after, before, describe, it } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { createToolEditDocument } from "../../src/agent-runtime/tools/edit-tool.js";
import { createToolReadDocument } from "../../src/agent-runtime/tools/read-tool.js";

async function withForcedPrimaryXlsxLoadFailure(run) {
  const xlsxProto = Object.getPrototypeOf(new ExcelJS.Workbook().xlsx);
  const originalLoad = xlsxProto.load;

  xlsxProto.load = async function patchedLoad(data, options) {
    if (!options) {
      throw new Error("forced primary parse failure");
    }
    return originalLoad.call(this, data, options);
  };

  try {
    await run();
  } finally {
    xlsxProto.load = originalLoad;
  }
}

describe("spreadsheetTools", () => {
  let tempDir;

  before(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "heswe-agents-spreadsheet-tools-"));
  });

  after(async () => {
    if (tempDir) {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("lists and reads specific worksheets", async () => {
    const workbook = new ExcelJS.Workbook();
    const tasks = workbook.addWorksheet("Tasks");
    tasks.addRow(["Task", "Status"]);
    tasks.addRow(["Write tests", "Done"]);
    const summary = workbook.addWorksheet("Summary");
    summary.addRow(["Metric", "Value"]);
    summary.addRow(["Total", 1]);
    await workbook.xlsx.writeFile(path.join(tempDir, "multi-sheet.xlsx"));

    const read = createToolReadDocument({ baseDir: tempDir });
    const list = await read.handler({ path: "multi-sheet.xlsx", listSheets: true });

    strictEqual(list.type, "excel");
    deepStrictEqual(list.sheets, ["Tasks", "Summary"]);
    strictEqual(list.defaultSheet, "Tasks");

    const summaryRead = await read.handler({
      path: "multi-sheet.xlsx",
      sheet: "Summary",
      asObjects: true,
      headerRow: "1",
    });
    strictEqual(summaryRead.type, "excel");
    strictEqual(summaryRead.sheet, "Summary");
    strictEqual(summaryRead.data[0].Metric, "Total");
    strictEqual(summaryRead.data[0].Value, 1);
  });

  it("keeps worksheet order and visibility when replacing a sheet", async () => {
    const file = "replace-sheet.xlsx";
    const fullPath = path.join(tempDir, file);
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Tasks").addRow(["old"]);
    workbook.addWorksheet("Private", { state: "veryHidden" }).addRow(["old private"]);
    workbook.addWorksheet("Summary").addRow(["keep"]);
    await workbook.xlsx.writeFile(fullPath);

    const edit = createToolEditDocument({ baseDir: tempDir });
    const replace = (content, sheet) => edit.handler({ path: file, operation: "write", content, sheet });
    strictEqual((await replace('[["new"]]')).status, "completed");
    strictEqual((await replace('[["new private"]]', "Private")).status, "completed");
    strictEqual((await edit.handler({ path: file, operation: "append_row", content: '["next"]' })).status, "completed");

    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.readFile(fullPath);
    deepStrictEqual(reopened.worksheets.map((sheet) => sheet.name), ["Tasks", "Private", "Summary"]);
    strictEqual(reopened.getWorksheet("Tasks").getCell("A1").value, "new");
    strictEqual(reopened.getWorksheet("Tasks").getCell("A2").value, "next");
    strictEqual(reopened.getWorksheet("Private").state, "veryHidden");
    strictEqual(reopened.getWorksheet("Private").getCell("A1").value, "new private");
    strictEqual(reopened.getWorksheet("Summary").getCell("A1").value, "keep");
  });

  it("uses displayed header labels when returning rows as objects", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Report");
    sheet.addRow([
      { richText: [{ text: "First " }, { font: { bold: true }, text: "name" }] },
      { text: "Website", hyperlink: "https://example.test" },
      { formula: '"Score"', result: "Score" },
      "__proto__",
      "Empty",
    ]);
    sheet.addRow(["Ada", "example.test", 0, "literal column"]);
    await workbook.xlsx.writeFile(path.join(tempDir, "header-labels.xlsx"));

    const read = createToolReadDocument({ baseDir: tempDir });
    const result = await read.handler({ path: "header-labels.xlsx", asObjects: true });
    deepStrictEqual(result.data, [{
      "First name": "Ada",
      Website: "example.test",
      Score: 0,
      ["__proto__"]: "literal column",
      Empty: null,
    }]);
    const sparse = await read.handler({ path: "header-labels.xlsx", asObjects: true, fillMissingCells: false });
    strictEqual(Object.hasOwn(sparse.data[0], "Empty"), false);
  });

  it("keeps repeated headings and positional keys distinct in object rows", async () => {
    const file = "repeated-headers.csv";
    await fs.promises.writeFile(path.join(tempDir, file), [
      "Cost,Cost,col_1,,col_4,col_1_2",
      "10,20,named,notes,other,reserved",
      "30,,later,,,",
    ].join("\n"));
    const read = createToolReadDocument({ baseDir: tempDir });
    const full = await read.handler({ path: file, asObjects: true });
    deepStrictEqual(full.data[0], {
      col_1_3: 10, Cost: 20, col_1: "named", col_4_2: "notes", col_4: "other", col_1_2: "reserved",
    });

    const sparse = await read.handler({ path: file, asObjects: true, start: 2, fillMissingCells: false });
    deepStrictEqual(sparse.data, [{ col_1_3: 30, col_1: "later" }]);
  });

  it("keeps typed workbook text literal when evaluating formulas", async () => {
    const file = "typed-text.xlsx";
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Report").addRow([
      "=1+2", "0012", "'quoted", { richText: [{ text: "TRUE" }] },
      { text: "=4+5", hyperlink: "https://example.test" },
      { formula: "LEN(B1)" }, { formula: "ISTEXT(A1)" }, { formula: "1+2" },
    ]);
    await workbook.xlsx.writeFile(path.join(tempDir, file));

    const read = createToolReadDocument({ baseDir: tempDir });
    const result = await read.handler({ path: file, valueMode: "compute" });
    deepStrictEqual(result.data, [["=1+2", "0012", "'quoted", "TRUE", "=4+5", 4, true, 3]]);

    const csv = "untyped-text.csv";
    await fs.promises.writeFile(path.join(tempDir, csv), "=1+2,4");
    const csvResult = await read.handler({ path: csv, valueMode: "compute" });
    deepStrictEqual(csvResult.data, [[3, 4]]);
  });

  it("auto-detects headers and handles result/compute value modes", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Report");
    sheet.addRow(["Notes only row"]);
    sheet.addRow(["Item", "A", "B", "Total"]);
    sheet.addRow(["One", 2, 3, { formula: "B3+C3", result: 5 }]);
    sheet.addRow([]);
    sheet.addRow(["Two", 7, 4, { formula: "B5+C5", result: 11 }]);
    await workbook.xlsx.writeFile(path.join(tempDir, "value-modes.xlsx"));

    const read = createToolReadDocument({ baseDir: tempDir });

    const raw = await read.handler({
      path: "value-modes.xlsx",
      sheet: "Report",
      asObjects: true,
      headerRow: "auto",
      valueMode: "raw",
      fillMissingCells: true,
      skipEmptyRows: true,
    });
    strictEqual(raw.headerRow, 2);
    strictEqual(raw.data[0].Total, "=B3+C3");
    strictEqual(raw.data[1].Total, "=B5+C5");

    const resultMode = await read.handler({
      path: "value-modes.xlsx",
      sheet: "Report",
      asObjects: true,
      headerRow: "2",
      valueMode: "result",
      skipEmptyRows: true,
    });
    strictEqual(resultMode.data[0].Total, 5);
    strictEqual(resultMode.data[1].Total, 11);

    const computeMode = await read.handler({
      path: "value-modes.xlsx",
      sheet: "Report",
      asObjects: true,
      headerRow: "2",
      valueMode: "compute",
      skipEmptyRows: true,
    });
    strictEqual(computeMode.data[0].Total, 5);
    strictEqual(computeMode.data[1].Total, 11);
  });

  it("blocks lossy edits when fallback parser is used unless explicitly allowed", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Tasks");
    sheet.addRow(["Task", "Status"]);
    sheet.addRow(["Review", "Done"]);
    const filePath = path.join(tempDir, "fallback-edit.xlsx");
    await workbook.xlsx.writeFile(filePath);

    const read = createToolReadDocument({ baseDir: tempDir });
    const edit = createToolEditDocument({ baseDir: tempDir });

    await withForcedPrimaryXlsxLoadFailure(async () => {
      const list = await read.handler({ path: "fallback-edit.xlsx", listSheets: true });
      ok(Array.isArray(list.warnings));
      ok(list.warnings[0].includes("forced primary parse failure"));

      const blocked = await edit.handler({
        path: "fallback-edit.xlsx",
        type: "excel",
        operation: "update_cell",
        sheet: "Tasks",
        cell: "B2",
        content: "Todo",
      });
      strictEqual(blocked.status, "failed");
      ok(blocked.output.includes("Editing aborted to prevent lossy save"));
      ok(Array.isArray(blocked.warnings));

      const allowed = await edit.handler({
        path: "fallback-edit.xlsx",
        type: "excel",
        operation: "update_cell",
        sheet: "Tasks",
        cell: "B2",
        content: "Todo",
        allowLossySpreadsheetFallback: true,
      });
      strictEqual(allowed.status, "completed");
      ok(Array.isArray(allowed.warnings));
    });

    const verify = createToolReadDocument({ baseDir: tempDir });
    const result = await verify.handler({
      path: "fallback-edit.xlsx",
      sheet: "Tasks",
      asObjects: true,
      headerRow: "1",
    });
    strictEqual(result.data[0].Status, "Todo");
  });
});
