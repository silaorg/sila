import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { SlackChannel } from "../src/channels/slack-channel.js";
import { Workspace } from "../src/workspace.js";

test("Workspace.run rejects invalid config instead of running with an undefined name", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-workspace-"));
  await fs.writeFile(path.join(workspacePath, "config.json"), "{invalid", "utf8");

  const workspace = new Workspace(workspacePath);
  await assert.rejects(workspace.run(), /Invalid JSON/);
  await assert.rejects(workspace.run(), /Invalid JSON/);
  assert.equal(workspace.name, "");
});

test("Workspace.run rejects malformed channel config instead of silently skipping it", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-workspace-"));
  const channelPath = path.join(workspacePath, "channels", "slack");
  await fs.mkdir(channelPath, { recursive: true });
  await fs.writeFile(
    path.join(workspacePath, "config.json"),
    `${JSON.stringify({ version: 1, name: "broken-channel" })}\n`,
    "utf8",
  );
  const channelConfigPath = path.join(channelPath, "config.json");
  await fs.writeFile(channelConfigPath, "example-token", "utf8");

  const workspace = new Workspace(workspacePath);
  await assert.rejects(workspace.run(), (error) => {
    assert.equal(error.message, `Invalid JSON in ${channelConfigPath}`);
    assert.equal(error.cause, undefined);
    return true;
  });
});

test("Workspace.run skips an unregistered channel named after an object method", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-workspace-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const channelPath = path.join(workspacePath, "channels", "custom");
  await fs.mkdir(channelPath, { recursive: true });
  await fs.writeFile(path.join(workspacePath, "config.json"), JSON.stringify({ version: 1, name: "mixed" }));
  await fs.writeFile(path.join(channelPath, "config.json"), JSON.stringify({ channel: "toString" }));
  const warn = t.mock.method(console, "warn", () => {});

  const workspace = new Workspace(workspacePath);
  await workspace.run();
  await workspace.stop();
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /Skipping unsupported channel type "toString"/);
});

test("Workspace.stop releases channels and allows a clean restart", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-workspace-"));
  const channelPath = path.join(workspacePath, "channels", "slack");
  await fs.mkdir(channelPath, { recursive: true });
  await fs.writeFile(
    path.join(workspacePath, "config.json"),
    `${JSON.stringify({ version: 1, name: "restartable" })}\n`,
    "utf8",
  );
  await fs.writeFile(
    path.join(channelPath, "config.json"),
    `${JSON.stringify({ channel: "slack", enabled: false })}\n`,
    "utf8",
  );

  const workspace = new Workspace(workspacePath);
  await workspace.run();
  await workspace.stop();
  await workspace.run();
  await workspace.stop();
});

test("shutdown during startup waits for the channel and shares its outcome", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-workspace-stop-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const channel = path.join(root, "channels", "slack");
  await fs.mkdir(channel, { recursive: true });
  await fs.writeFile(path.join(root, "config.json"), JSON.stringify({ version: 1, name: "example" }));
  await fs.writeFile(path.join(channel, "config.json"), JSON.stringify({ channel: "slack" }));

  const entered = Promise.withResolvers();
  const ready = Promise.withResolvers();
  const order = [];
  t.mock.method(SlackChannel.prototype, "run", async () => {
    entered.resolve();
    await ready.promise;
    order.push("started");
  });
  const stop = t.mock.method(SlackChannel.prototype, "stop", async () => {
    order.push("stopped");
    throw new Error("channel shutdown failed");
  });

  const workspace = new Workspace(root);
  const starting = workspace.run();
  await entered.promise;
  const stops = Promise.allSettled([workspace.stop(), workspace.stop()]);
  await assert.rejects(workspace.run(), /already running/);
  ready.resolve();
  await starting;
  const results = await stops;
  assert.deepEqual(order, ["started", "stopped"]);
  for (const result of results) {
    assert.equal(result.status, "rejected");
    assert.match(result.reason.errors[0].message, /channel shutdown failed/);
  }

  stop.mock.mockImplementation(async () => {});
  await workspace.run();
  await workspace.stop();
});
