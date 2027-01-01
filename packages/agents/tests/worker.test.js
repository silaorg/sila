import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("worker drains accepted turns once and rejects messages queued after stop", async (t) => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "worker-stop-"));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const turn = (id) => ({
    type: "request",
    id,
    method: "handleThreadMessage",
    input: { threadId: id, threadDir: path.join(workspace, id), userId: "tester", text: "hello" },
  });
  const requests = [
    turn("before"),
    { type: "request", id: "stop", method: "stop" },
    { type: "request", id: "again", method: "stop" },
    turn("late"),
  ];
  const worker = fileURLToPath(new URL("../src/worker.js", import.meta.url));
  const child = spawnSync(process.execPath, [worker, "--workspace", workspace], {
    env: { PATH: process.env.PATH },
    input: requests.map((request) => JSON.stringify(request)).join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  const responses = child.stdout.trim().split("\n").map(JSON.parse)
    .filter((message) => message.type === "response");
  const late = responses.find((response) => response.requestId === "late");
  assert.equal(late.ok, false);
  assert.match(late.error.message, /stopping/);
  await assert.rejects(fs.stat(path.join(workspace, "late")), { code: "ENOENT" });
  assert.deepEqual(responses.filter((response) => response.ok).map((response) => response.requestId),
    ["before", "stop", "again"]);
});
