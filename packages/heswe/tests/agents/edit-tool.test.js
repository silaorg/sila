import { after, before, describe, it } from "node:test";
import { ok, strictEqual } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Document, Packer, Paragraph, TextRun } from "docx";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { createToolEditDocument } from "../../src/agent-runtime/tools/edit-tool.js";

describe("editTool", () => {
  let tempDir;

  before(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "heswe-agents-edit-"));
  });

  after(async () => {
    if (tempDir) {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("writes and appends content", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });

    const write = await tool.handler({
      path: "doc.txt",
      operation: "write",
      content: "Hello",
    });
    strictEqual(write.status, "completed");

    const append = await tool.handler({
      path: "doc.txt",
      operation: "append",
      content: "\nWorld",
    });
    strictEqual(append.status, "completed");

    const content = await fs.promises.readFile(path.join(tempDir, "doc.txt"), "utf8");
    strictEqual(content, "Hello\nWorld");
  });

  it("replaces exact text", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    await fs.promises.writeFile(path.join(tempDir, "replace.txt"), "A\nB\nC", "utf8");

    const result = await tool.handler({
      path: "replace.txt",
      operation: "replace",
      search: "B",
      replace: "Bee",
    });

    strictEqual(result.status, "completed");
    const content = await fs.promises.readFile(path.join(tempDir, "replace.txt"), "utf8");
    strictEqual(content, "A\nBee\nC");
  });

  it("leaves a file with invalid UTF-8 intact when replacing text", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const file = path.join(tempDir, "legacy.txt");
    const original = Buffer.from("café: Draft", "latin1");
    await fs.promises.writeFile(file, original);

    const result = await tool.handler({ path: file, operation: "replace", search: "Draft", replace: "Final" });

    strictEqual(result.status, "failed");
    ok(result.output.includes("UTF-8"));
    ok((await fs.promises.readFile(file)).equals(original));
  });

  it("fails replace when search text is missing", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    await fs.promises.writeFile(path.join(tempDir, "missing.txt"), "Alpha", "utf8");

    const result = await tool.handler({
      path: "missing.txt",
      operation: "replace",
      search: "Beta",
      replace: "Gamma",
    });

    strictEqual(result.status, "failed");
    ok(result.output.includes("Search text not found"));
  });

  it("writes, appends row, and updates cells in spreadsheets", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const filePath = path.join(tempDir, "budget.xlsx");

    const write = await tool.handler({
      path: "budget.xlsx",
      type: "excel",
      operation: "write",
      content: JSON.stringify([
        ["Item", "Amount"],
        ["Hosting", 10],
      ]),
    });
    strictEqual(write.status, "completed");

    const append = await tool.handler({
      path: "budget.xlsx",
      type: "excel",
      operation: "append_row",
      content: JSON.stringify(["Storage", 5]),
    });
    strictEqual(append.status, "completed");

    const update = await tool.handler({
      path: "budget.xlsx",
      type: "excel",
      operation: "update_cell",
      cell: "B2",
      content: "15",
    });
    strictEqual(update.status, "completed");

    const formula = await tool.handler({
      path: "budget.xlsx",
      type: "excel",
      operation: "update_cell",
      cell: "B4",
      content: "=B2+B3",
    });
    strictEqual(formula.status, "completed");

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const sheet = workbook.worksheets[0];
    strictEqual(sheet.getCell("A2").value, "Hosting");
    strictEqual(sheet.getCell("B2").value, 15);
    strictEqual(sheet.getCell("A3").value, "Storage");
    strictEqual(sheet.getCell("B3").value, 5);
    strictEqual(sheet.getCell("B4").value.formula, "B2+B3");
  });

  it("preserves other sheets when editing an extensionless Excel workbook", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const edit = (input) => tool.handler({ path: "ledger", type: "excel", ...input });

    strictEqual((await edit({ operation: "write", sheet: "Budget", content: '[["Plan"]]' })).status, "completed");
    strictEqual((await edit({ operation: "write", sheet: "Notes", content: '[["Draft"]]' })).status, "completed");
    strictEqual((await edit({ operation: "update_cell", sheet: "Notes", cell: "A1", content: "Final" })).status, "completed");

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(path.join(tempDir, "ledger"));
    strictEqual(workbook.getWorksheet("Budget").getCell("A1").value, "Plan");
    strictEqual(workbook.getWorksheet("Notes").getCell("A1").value, "Final");
  });

  it("edits the single CSV table even when a worksheet name is supplied", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const csvPath = path.join(tempDir, "items.csv");
    const edit = (input) => tool.handler({ path: "items.csv", sheet: "Inventory", ...input });
    const read = () => fs.promises.readFile(csvPath, "utf8");
    await fs.promises.writeFile(csvPath, "Item,Count\nPen,2", "utf8");

    strictEqual((await edit({ operation: "update_cell", cell: "B2", content: "3" })).status, "completed");
    strictEqual(await read(), "Item,Count\nPen,3");
    strictEqual((await edit({ operation: "append_row", content: '["Pencil",4]' })).status, "completed");
    strictEqual(await read(), "Item,Count\nPen,3\nPencil,4");
    strictEqual((await edit({ operation: "write", content: '[["New"],["Data"]]' })).status, "completed");
    strictEqual(await read(), "New\nData");
  });

  it("preserves CSV identifiers, dates and decimal text across edits", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const csvPath = path.join(tempDir, "orders.csv");
    const edit = (input) => tool.handler({ path: csvPath, ...input });
    const original = "ID,Date,Amount,Code\n9007199254740993,2026-01-02,2.50,00123";
    await fs.promises.writeFile(csvPath, original);

    const append = await edit({ operation: "append_row", content: '["0002","2026-01-03","1.00",""]' });
    strictEqual(append.status, "completed");
    strictEqual(await fs.promises.readFile(csvPath, "utf8"), original + "\n0002,2026-01-03,1.00,");

    const update = await edit({ operation: "update_cell", cell: "D3", content: "0007" });
    strictEqual(update.status, "completed");
    strictEqual(await fs.promises.readFile(csvPath, "utf8"), original + "\n0002,2026-01-03,1.00,0007");
  });

  it("preserves the original Word file when the requested edit changes no text", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const wordPath = path.join(tempDir, "formatted.docx");
    const paragraph = new Paragraph({ children: [new TextRun({ text: "Heading", bold: true })] });
    const original = await Packer.toBuffer(new Document({ sections: [{ children: [paragraph] }] }));
    await fs.promises.writeFile(wordPath, original);

    for (const edit of [
      { operation: "append", content: "" },
      { operation: "replace", search: "Heading", replace: "Heading" },
    ]) {
      const result = await tool.handler({ path: wordPath, ...edit });
      strictEqual(result.status, "completed");
      ok((await fs.promises.readFile(wordPath)).equals(original), edit.operation);
    }
  });

  it("writes, appends, and replaces content in Word documents", async () => {
    const tool = createToolEditDocument({ baseDir: tempDir });
    const wordPath = path.join(tempDir, "notes.docx");

    const write = await tool.handler({
      path: "notes.docx",
      type: "word",
      operation: "write",
      content: "Alpha",
    });
    strictEqual(write.status, "completed");

    const append = await tool.handler({
      path: "notes.docx",
      type: "word",
      operation: "append",
      content: "Beta",
    });
    strictEqual(append.status, "completed");

    const replace = await tool.handler({
      path: "notes.docx",
      type: "word",
      operation: "replace",
      search: "Beta",
      replace: "Gamma",
    });
    strictEqual(replace.status, "completed");

    const extracted = await mammoth.extractRawText({ buffer: await fs.promises.readFile(wordPath) });
    ok(extracted.value.includes("Alpha"));
    ok(extracted.value.includes("Gamma"));
  });
});
