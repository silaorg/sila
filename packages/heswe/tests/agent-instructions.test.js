import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { defaultSlackInstructions } from "../src/agent-runtime/index.js";
import { loadWorkspaceAgentInstructions } from "../src/agent-instructions.js";

test("loadWorkspaceAgentInstructions overrides default base instructions with custom files", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-instructions-"));
  const workspacePath = path.join(tempRoot, "workspace");
  const instructionsDir = path.join(workspacePath, "agents", "default", "instructions");

  await fs.mkdir(path.join(instructionsDir, "team"), { recursive: true });
  await fs.writeFile(path.join(instructionsDir, "01-core.md"), "Custom instructions.\n", "utf8");
  await fs.writeFile(path.join(instructionsDir, "team", "02-style.txt"), "Follow team style.\n", "utf8");

  const instructions = await loadWorkspaceAgentInstructions(workspacePath, "slack");
  assert.equal(instructions.includes("You're an assistant for the user."), false);
  assert.match(instructions, /<formatting>/);
  assert.match(instructions, /Use Slack mrkdwn syntax/);
  assert.match(instructions, /<environment>/);
  assert.match(
    instructions,
    /<instruction src="agents\/default\/instructions\/01-core\.md">Custom instructions\.\n<\/instruction>/,
  );
  assert.match(
    instructions,
    /<instruction src="agents\/default\/instructions\/team\/02-style\.txt">Follow team style\.\n<\/instruction>/,
  );
  assert.ok(
    instructions.indexOf("instructions/01-core.md") < instructions.indexOf("instructions/team/02-style.txt"),
  );
  assert.ok(instructions.indexOf("instructions/team/02-style.txt") < instructions.indexOf("<environment>"));
});

test("loadWorkspaceAgentInstructions falls back to default instructions", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-instructions-"));
  const workspacePath = path.join(tempRoot, "workspace");

  const instructions = await loadWorkspaceAgentInstructions(workspacePath, "slack");
  assert.equal(instructions, defaultSlackInstructions());
});

test("loadWorkspaceAgentInstructions ignores binary files in custom instructions directory", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-instructions-"));
  const workspacePath = path.join(tempRoot, "workspace");
  const instructionsDir = path.join(workspacePath, "agents", "default", "instructions");

  await fs.mkdir(instructionsDir, { recursive: true });
  await fs.writeFile(path.join(instructionsDir, "base.md"), "Text instruction.\n", "utf8");
  await fs.writeFile(path.join(instructionsDir, "logo.bin"), Buffer.from([0, 1, 2, 3]));

  const instructions = await loadWorkspaceAgentInstructions(workspacePath, "slack");
  assert.match(instructions, /<instruction src="agents\/default\/instructions\/base\.md">/);
  assert.equal(instructions.includes("logo.bin"), false);
});

test("keeps defaults until a workspace instruction contains complete UTF-8", async (t) => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-instruction-encoding-"));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const directory = path.join(workspace, "agents", "default", "instructions");
  await fs.mkdir(directory, { recursive: true });
  const file = path.join(directory, "style.md");
  const text = "Reply in 日本語";
  await fs.writeFile(file, Buffer.from(text).subarray(0, -1));
  assert.equal(await loadWorkspaceAgentInstructions(workspace, "slack"), defaultSlackInstructions());

  await fs.writeFile(path.join(directory, "logo.bin"), Buffer.from([0xff, 0xd8, 0xff]));
  await fs.writeFile(file, text);
  const instructions = await loadWorkspaceAgentInstructions(workspace, "slack");
  assert.ok(instructions.includes(text));
  assert.doesNotMatch(instructions, /logo\.bin/);
  assert.match(instructions, /Use Slack mrkdwn syntax/);
});

test("reloads the instruction list when a discovered file is renamed", async (t) => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-instruction-reload-"));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const directory = path.join(workspace, "agents", "default", "instructions");
  const previous = path.join(directory, "draft.md");
  const current = path.join(directory, "current.md");
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(previous, "Use the workspace style.");
  const readFile = fs.readFile;
  t.mock.method(fs, "readFile", async (file, ...args) => {
    if (file === previous) await fs.rename(previous, current);
    return readFile(file, ...args);
  });

  const instructions = await loadWorkspaceAgentInstructions(workspace, "slack");
  assert.match(instructions, /src="agents\/default\/instructions\/current\.md">Use the workspace style\./);
  assert.doesNotMatch(instructions, /draft\.md/);
  assert.match(instructions, /Use Slack mrkdwn syntax/);
});

test("discovers an instruction directory renamed during traversal", async (t) => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-instruction-reload-"));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const directory = path.join(workspace, "agents", "default", "instructions");
  const previous = path.join(directory, "team");
  const current = path.join(directory, "shared");
  await fs.mkdir(previous, { recursive: true });
  await fs.writeFile(path.join(previous, "style.md"), "Use the workspace style.");
  const readdir = fs.readdir;
  t.mock.method(fs, "readdir", async (dir, ...args) => {
    if (dir === previous) await fs.rename(previous, current);
    return readdir(dir, ...args);
  });

  const instructions = await loadWorkspaceAgentInstructions(workspace, "slack");
  assert.match(instructions, /shared\/style\.md">Use the workspace style\./);
});
