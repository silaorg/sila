import { after, before, describe, it } from "node:test";
import { ok, strictEqual } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createToolSearchReplacePatch } from "../../src/agent-runtime/tools/patch-tool.js";

describe("patchTool", () => {
  let tempDir;

  before(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "heswe-agents-patch-"));
  });

  after(async () => {
    if (tempDir) {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("leaves invalid UTF-8 untouched even when the target line matches", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    const file = path.join(tempDir, "legacy.txt");
    const original = Buffer.from("Draft\ncafé\n", "latin1");
    await fs.promises.writeFile(file, original);

    const result = await tool.handler({
      patch: "legacy.txt\n<<<<<<< SEARCH\nDraft\n=======\nFinal\n>>>>>>> REPLACE",
    });

    strictEqual(result.status, "failed");
    ok(result.output.includes("UTF-8"));
    ok((await fs.promises.readFile(file)).equals(original));
  });

  it("creates a file when target does not exist", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    const result = await tool.handler({
      patch: `
newfile.txt
<<<<<<< SEARCH
=======
Hello World
>>>>>>> REPLACE
`,
    });
    strictEqual(result.status, "completed");

    const content = await fs.promises.readFile(path.join(tempDir, "newfile.txt"), "utf8");
    strictEqual(content, "Hello World");
  });

  it("replaces content in an existing file", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    await fs.promises.writeFile(path.join(tempDir, "existing.txt"), "Line 1\nLine 2\nLine 3", "utf8");

    const result = await tool.handler({
      patch: `
existing.txt
<<<<<<< SEARCH
Line 2
=======
Line Two
>>>>>>> REPLACE
`,
    });
    strictEqual(result.status, "completed");

    const content = await fs.promises.readFile(path.join(tempDir, "existing.txt"), "utf8");
    strictEqual(content, "Line 1\nLine Two\nLine 3");
  });

  it("removes matched text when the replacement block is empty", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    const target = path.join(tempDir, "remove.txt");
    await fs.promises.writeFile(target, "Keep this. Remove this.", "utf8");

    const result = await tool.handler({
      patch: "remove.txt\n<<<<<<< SEARCH\n Remove this.\n=======\n>>>>>>> REPLACE",
    });

    strictEqual(result.status, "completed");
    strictEqual(await fs.promises.readFile(target, "utf8"), "Keep this.");
  });

  it("fails when search block is not found", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    await fs.promises.writeFile(path.join(tempDir, "fail.txt"), "Hello", "utf8");

    const result = await tool.handler({
      patch: `
fail.txt
<<<<<<< SEARCH
Goodbye
=======
Hi
>>>>>>> REPLACE
`,
    });
    strictEqual(result.status, "failed");
    ok(result.output.includes("SEARCH block not found"));
  });

  it("applies consecutive blocks to the same file and rejects an unfinished final block", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    const target = path.join(tempDir, "consecutive.txt");
    const patch = [
      "consecutive.txt", "<<<<<<< SEARCH", "old", "=======", "draft", ">>>>>>> REPLACE",
      "<<<<<<< SEARCH", "draft", "=======", "final", ">>>>>>> REPLACE",
    ].join("\n");
    await fs.promises.writeFile(target, "old", "utf8");

    const incomplete = await tool.handler({ patch: patch.slice(0, patch.lastIndexOf(">>>>>>> REPLACE")) });
    strictEqual(incomplete.status, "failed");
    strictEqual(await fs.promises.readFile(target, "utf8"), "old");

    const complete = await tool.handler({ patch });
    strictEqual(complete.status, "completed");
    ok(complete.output.includes("2 changes"));
    strictEqual(await fs.promises.readFile(target, "utf8"), "final");
  });

  it("handles multiple files in one patch", async () => {
    const tool = createToolSearchReplacePatch({ baseDir: tempDir });
    const result = await tool.handler({
      patch: `
multi1.txt
<<<<<<< SEARCH
=======
File 1 Content
>>>>>>> REPLACE
multi2.txt
<<<<<<< SEARCH
=======
File 2 Content
>>>>>>> REPLACE
`,
    });
    strictEqual(result.status, "completed");

    const content1 = await fs.promises.readFile(path.join(tempDir, "multi1.txt"), "utf8");
    strictEqual(content1, "File 1 Content");

    const content2 = await fs.promises.readFile(path.join(tempDir, "multi2.txt"), "utf8");
    strictEqual(content2, "File 2 Content");
  });
});
