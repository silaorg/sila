import { after, before, describe, it } from "node:test";
import { ok, strictEqual } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createToolApplyPatch } from "../../src/agent-runtime/tools/apply-patch-tool.js";

describe("applyPatchTool", () => {
  let tempDir;

  before(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "heswe-agents-apply-patch-"));
  });

  after(async () => {
    if (tempDir) {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("leaves invalid UTF-8 untouched even when the target line matches", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });
    const file = path.join(tempDir, "legacy.txt");
    const original = Buffer.from("Draft\ncafé\n", "latin1");
    await fs.promises.writeFile(file, original);

    const result = await tool.handler({
      operation: { type: "update_file", path: "legacy.txt", diff: "-Draft\n+Final" },
    });

    strictEqual(result.status, "failed");
    ok(result.output.includes("UTF-8"));
    ok((await fs.promises.readFile(file)).equals(original));
  });

  it("creates a file using create_file operation", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });

    const result = await tool.handler({
      operation: {
        type: "create_file",
        path: "create.txt",
        diff: "+Hello\n+World",
      },
    });

    strictEqual(result.status, "completed");
    const content = await fs.promises.readFile(path.join(tempDir, "create.txt"), "utf8");
    strictEqual(content, "Hello\nWorld");
  });

  it("preserves an existing file when create_file targets it", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });
    const target = path.join(tempDir, "existing.txt");
    await fs.promises.writeFile(target, "Original notes", "utf8");

    const result = await tool.handler({
      operation: { type: "create_file", path: "existing.txt", diff: "+Replacement" },
    });

    strictEqual(result.status, "failed");
    strictEqual(await fs.promises.readFile(target, "utf8"), "Original notes");
  });

  it("reports a malformed file URL as a failed patch", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });
    const result = await tool.handler({
      operation: { type: "create_file", path: `${pathToFileURL(tempDir).href}/bad%.txt`, diff: "+Hello" },
    });

    strictEqual(result.status, "failed");
    strictEqual(fs.existsSync(path.join(tempDir, "bad%.txt")), false);
  });

  it("updates an existing file using update_file operation", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });
    await fs.promises.writeFile(path.join(tempDir, "update.txt"), "Line 1\nLine 2\nLine 3", "utf8");

    const result = await tool.handler({
      operation: {
        type: "update_file",
        path: "update.txt",
        diff: "-Line 2\n+Line Two",
      },
    });

    strictEqual(result.status, "completed");
    const content = await fs.promises.readFile(path.join(tempDir, "update.txt"), "utf8");
    strictEqual(content, "Line 1\nLine Two\nLine 3");
  });

  it("deletes a file using delete_file operation", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });
    await fs.promises.writeFile(path.join(tempDir, "delete.txt"), "To delete", "utf8");

    const result = await tool.handler({
      operation: {
        type: "delete_file",
        path: "delete.txt",
      },
    });

    strictEqual(result.status, "completed");
    strictEqual(fs.existsSync(path.join(tempDir, "delete.txt")), false);
  });

  it("fails when update_file target does not exist", async () => {
    const tool = createToolApplyPatch({ baseDir: tempDir });
    const result = await tool.handler({
      operation: {
        type: "update_file",
        path: "missing.txt",
        diff: "-old\n+new",
      },
    });

    strictEqual(result.status, "failed");
    ok(result.output.includes("File not found"));
  });
});
