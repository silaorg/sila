import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { LangMessage } from "aiwrapper";
import {
  AppWorkspaceError,
  AppWorkspaceService,
} from "../src/app-workspace-service.js";
import { ThreadStore } from "../src/thread-store.js";

test("AppWorkspaceService scopes API threads to a user and emits changes", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  const store = new ThreadStore();
  const changes = [];
  const service = new AppWorkspaceService({
    workspacePath,
    threadStore: store,
    onChange(change) {
      changes.push(change);
    },
    async createAgentRuntime() {
      return {
        async handleThreadMessage(input) {
          await store.appendMessages(input.threadDir, [
            new LangMessage("user", [{
              type: "text",
              text: `<@${input.userId}>: ${input.text}`,
            }]),
            new LangMessage("assistant", []),
            new LangMessage("tool-results", [{
              type: "text",
              text: "internal tool output",
            }]),
            new LangMessage("assistant", [{ type: "text", text: "Hello from Heswe AI" }]),
          ]);
          return { responded: true, answer: "Hello from Heswe AI" };
        },
      };
    },
  });

  const created = await service.createThread("user-a", { title: "First chat" });
  assert.equal(created.title, "First chat");
  assert.equal((await service.listThreads("user-a")).length, 1);
  assert.equal((await service.listThreads("user-b")).length, 0);

  const result = await service.sendMessage("user-a", created.id, "Hello");
  assert.equal(result.answer, "Hello from Heswe AI");

  const reads = t.mock.method(store, "loadEvents");
  const thread = await service.getThread("user-a", created.id);
  assert.equal(reads.mock.callCount(), 1);
  assert.equal(thread.messageCount, 4);
  assert.equal(thread.preview, "Hello from Heswe AI");
  assert.deepEqual(thread.messages.map((message) => message.text), [
    "Hello",
    "Hello from Heswe AI",
  ]);
  assert.equal("events" in thread, false);
  assert.deepEqual(
    Object.keys(thread.messages[0]).sort(),
    ["at", "attachments", "id", "role", "text"],
  );
  assert.equal(thread.progress, null);
  assert.deepEqual(changes.map((change) => change.type), [
    "thread.created",
    "thread.changed",
  ]);

  await assert.rejects(
    service.getThread("user-b", created.id),
    /Thread not found/,
  );
});

test("AppWorkspaceService exposes live progress and groups tool use with the reply", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-progress-"));
  const store = new ThreadStore();
  const connectTool = { name: "connect_service", arguments: { apiKey: "example-credential" } };
  let releaseRuntime;
  const runtimeReleased = new Promise((resolve) => {
    releaseRuntime = resolve;
  });
  const changes = [];
  const service = new AppWorkspaceService({
    workspacePath,
    threadStore: store,
    onChange(change) {
      changes.push(change);
    },
    createAgentRuntime() {
      return {
        async handleThreadMessage(input) {
          await store.appendMessages(input.threadDir, [
            new LangMessage("user", input.text, {
              app: { text: input.publicText, attachments: [] },
            }),
          ]);
          await input.onAssistantResponding();
          await input.onAssistantProgress({
            text: "I will inspect the workspace.",
            toolNames: ["execute_command", connectTool.name],
            tools: [{
              name: "execute_command",
              arguments: { command: "ls -la" },
            }, connectTool],
          });
          await runtimeReleased;
          await store.appendMessages(input.threadDir, [
            new LangMessage("assistant", [{
              type: "text",
              text: "I will inspect the workspace.",
            }, {
              type: "tool",
              name: "execute_command",
              callId: "call-1",
              arguments: { command: "ls -la" },
            }, {
              type: "tool",
              callId: "call-2",
              ...connectTool,
            }]),
            new LangMessage("tool-results", [{
              type: "tool-result",
              name: "execute_command",
              callId: "call-1",
              result: { stdout: "assets\n" },
            }, {
              type: "tool-result",
              name: connectTool.name,
              callId: "call-2",
              result: "connected",
            }]),
            new LangMessage("assistant", [{ type: "text", text: "The workspace is ready." }]),
          ]);
          return { responded: true, answer: "The workspace is ready." };
        },
      };
    },
  });
  const thread = await service.createThread("user-a");
  const sending = service.sendMessage("user-a", thread.id, "Check the workspace");

  while (changes.filter((change) => change.type === "thread.changed").length < 2) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  const inProgress = await service.getThread("user-a", thread.id);
  assert.equal(inProgress.progress.status, "acting");
  assert.equal(inProgress.progress.activities[0].name, "execute_command");
  assert.equal(inProgress.progress.activities[1].preview, "");
  assert.equal(inProgress.messages[0].text, "Check the workspace");

  releaseRuntime();
  await sending;

  const completed = await service.getThread("user-a", thread.id);
  assert.equal(completed.progress, null);
  assert.deepEqual(completed.messages.map((message) => message.text), [
    "Check the workspace",
    "The workspace is ready.",
  ]);
  assert.equal(completed.messages[1].activities.length, 2);
  assert.equal(completed.messages[1].activities[1].preview, "");
  assert.match(completed.messages[1].activities[0].id, /:call-1$/);
  assert.deepEqual(
    {
      ...completed.messages[1].activities[0],
      id: "[stable event id]",
    },
    {
      id: "[stable event id]",
      name: "execute_command",
      preview: "ls -la",
      status: "complete",
    },
  );
});

test("AppWorkspaceService rejects unsafe thread ids and oversized messages", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  const service = new AppWorkspaceService({
    workspacePath,
    async createAgentRuntime() {
      throw new Error("should not run");
    },
  });

  await assert.rejects(service.getThread("user-a", "../escape"), /Invalid thread id/);
  const created = await service.createThread("user-a");
  await assert.rejects(
    service.sendMessage("user-a", created.id, "x".repeat(50_001)),
    /50,000 characters/,
  );
});

test("AppWorkspaceService exposes stable error codes", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  const service = new AppWorkspaceService({ workspacePath });

  await assert.rejects(
    service.getThread("user-a", "../escape"),
    (error) => error instanceof AppWorkspaceError && error.code === "invalid_input",
  );
  await assert.rejects(
    service.getThread("user-a", "missing"),
    (error) => error instanceof AppWorkspaceError && error.code === "not_found",
  );
});

test("AppWorkspaceService publishes persisted changes even when the agent fails", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  const changes = [];
  const service = new AppWorkspaceService({
    workspacePath,
    onChange(change) {
      changes.push(change);
    },
    createAgentRuntime() {
      return {
        async handleThreadMessage() {
          throw new Error("provider unavailable");
        },
      };
    },
  });
  const created = await service.createThread("user-a");

  await assert.rejects(
    service.sendMessage("user-a", created.id, "Hello"),
    /provider unavailable/,
  );

  assert.deepEqual(changes.map((change) => change.type), [
    "thread.created",
    "thread.changed",
  ]);
});

test("AppWorkspaceService turns agent provider errors into actionable input errors", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  const providerError = Object.assign(
    new Error("missing key at /private/workspace"),
    { code: "provider_config" },
  );
  const service = new AppWorkspaceService({
    workspacePath,
    createAgentRuntime() {
      return {
        async handleThreadMessage() {
          throw providerError;
        },
      };
    },
  });
  const created = await service.createThread("user-a");

  await assert.rejects(
    service.sendMessage("user-a", created.id, "Hello"),
    (error) => {
      assert.ok(error instanceof AppWorkspaceError);
      assert.equal(error.code, "invalid_input");
      assert.equal(
        error.message,
        "Check the workspace model settings and API key, then try again.",
      );
      assert.equal(error.cause, providerError);
      return true;
    },
  );
});

test("AppWorkspaceService retries runtime creation after a startup failure", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  let attempts = 0;
  const service = new AppWorkspaceService({
    workspacePath,
    createAgentRuntime() {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("temporary startup failure");
      }
      return {
        async handleThreadMessage() {
          return { responded: false, answer: "" };
        },
      };
    },
  });
  const created = await service.createThread("user-a");

  await assert.rejects(
    service.sendMessage("user-a", created.id, "First"),
    /temporary startup failure/,
  );
  const result = await service.sendMessage("user-a", created.id, "Second");

  assert.equal(attempts, 2);
  assert.deepEqual(result, { responded: false, answer: "" });
});

test("an invalid API key leaves the selected model and saved keys intact", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const service = new AppWorkspaceService({ workspacePath });
  const previous = await service.updateModelSettings({
    provider: "openai", model: "previous-model", apiKeys: { openai: "previous-key" },
  });

  await assert.rejects(service.updateModelSettings({
    provider: "anthropic", model: "new-model", apiKeys: { anthropic: "first\nsecond" },
  }), { code: "invalid_input", message: "API key contains unsupported characters." });
  assert.deepEqual(await service.getModelSettings(), previous);
  assert.equal(await fs.readFile(path.join(workspacePath, ".env"), "utf8"), 'OPENAI_API_KEY="previous-key"\n');
});

test("updating model settings restarts the cached agent runtime", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  let runtimeCreations = 0;
  let runtimeStops = 0;
  const service = new AppWorkspaceService({
    workspacePath,
    createAgentRuntime() {
      runtimeCreations += 1;
      return {
        async handleThreadMessage() {
          return { responded: false, answer: "" };
        },
        async stop() {
          runtimeStops += 1;
        },
      };
    },
  });
  const created = await service.createThread("user-a");

  await service.sendMessage("user-a", created.id, "Before settings");
  await service.updateModelSettings({
    provider: "openai",
    model: "gpt-5.4",
    apiKeys: { openai: "workspace-key" },
  });
  await service.sendMessage("user-a", created.id, "After settings");

  assert.equal(runtimeCreations, 2);
  assert.equal(runtimeStops, 1);
});

test("turns submitted during a model change use the new worker after earlier turns finish", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-model-change-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const order = [];
  let generation = 0;
  const service = new AppWorkspaceService({
    workspacePath,
    createAgentRuntime() {
      const id = ++generation;
      return {
        async handleThreadMessage(input) {
          order.push(`${id}: ${input.text}`);
          if (input.text === "before") {
            entered.resolve();
            await release.promise;
          }
          return { responded: true, answer: input.text };
        },
        async stop() { order.push(`${id}: stopped`); },
      };
    },
  });
  t.after(() => service.stop());
  const first = await service.createThread("user");
  const second = await service.createThread("user");
  const before = service.sendMessage("user", first.id, "before");
  await entered.promise;
  const change = service.updateModelSettings({ provider: "mock", model: "auto" });
  const after = service.sendMessage("user", second.id, "after");
  release.resolve();
  await Promise.all([before, change, after]);
  assert.deepEqual(order, ["1: before", "1: stopped", "2: after"]);
});

test("failed model changes release turns and interleaved reads see each completed save", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-model-saves-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const service = new AppWorkspaceService({
    workspacePath,
    createAgentRuntime: () => ({
      handleThreadMessage: async () => ({ responded: true, answer: "ready" }),
    }),
  });
  t.after(() => service.stop());
  const thread = await service.createThread("user");
  const invalid = assert.rejects(service.updateModelSettings({ provider: "missing" }), { code: "invalid_input" });
  const reply = service.sendMessage("user", thread.id, "hello");
  await invalid;
  assert.equal((await reply).answer, "ready");

  const [first, afterFirst, second, afterSecond] = await Promise.all([
    service.updateModelSettings({ provider: "openai", model: "one", apiKeys: { openai: "key-one" } }),
    service.getModelSettings(),
    service.updateModelSettings({ provider: "anthropic", model: "two", apiKeys: { anthropic: "key-two" } }),
    service.getModelSettings(),
  ]);
  assert.deepEqual(afterFirst, first);
  assert.deepEqual(afterSecond, second);
  assert.equal(first.provider, "openai");
  assert.equal(second.provider, "anthropic");
  const final = await service.getModelSettings();
  assert.equal(final.model, "two");
  for (const id of ["openai", "anthropic"]) {
    assert.equal(final.providers.find((provider) => provider.id === id).apiKeySource, "workspace");
  }
});

test("app files use scoped references for uploads, shared assets, and agent context", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-files-"));
  await fs.mkdir(path.join(workspacePath, "assets"), { recursive: true });
  await fs.writeFile(path.join(workspacePath, "assets", "brief.md"), "# Brief\n");
  const store = new ThreadStore();
  let runtimeInput;
  const service = new AppWorkspaceService({
    workspacePath,
    threadStore: store,
    createAgentRuntime() {
      return {
        async handleThreadMessage(input) {
          runtimeInput = input;
          await store.appendMessages(input.threadDir, [
            new LangMessage(
              "user",
              `<@${input.userId}>: ${input.text}`,
              {
                app: {
                  text: input.publicText,
                  attachments: input.attachments,
                },
              },
            ),
          ]);
          return { responded: false, answer: "" };
        },
      };
    },
  });
  const thread = await service.createThread("user-a");
  const [uploaded] = await service.uploadFiles("user-a", thread.id, [{
    name: "../notes?.txt",
    type: "image/png",
    data: new TextEncoder().encode("hello"),
  }]);

  assert.match(uploaded.reference, /^thread:files\/\d{4}\/\d{2}\/\d{2}\/notes_\.txt$/);
  assert.equal(uploaded.kind, "text");
  assert.equal(
    await fs.readFile(
      (await service.getFile("user-a", thread.id, uploaded.reference)).absolutePath,
      "utf8",
    ),
    "hello",
  );

  const listed = await service.listFiles("user-a", thread.id);
  assert.deepEqual(
    listed.map((file) => file.reference).sort(),
    ["thread:" + uploaded.path, "workspace:assets/brief.md"].sort(),
  );
  assert.deepEqual(
    (await service.listFiles("user-a", thread.id, "brief")).map((file) => file.name),
    ["brief.md"],
  );

  const [removable] = await service.uploadFiles("user-a", thread.id, [{
    name: "remove-me.txt",
    type: "text/plain",
    data: new TextEncoder().encode("temporary"),
  }]);
  await service.removeUploadedFile("user-a", thread.id, removable.reference);
  await assert.rejects(
    service.getFile("user-a", thread.id, removable.reference),
    (error) => error instanceof AppWorkspaceError && error.code === "not_found",
  );
  await assert.rejects(
    service.removeUploadedFile("user-a", thread.id, "workspace:assets/brief.md"),
    /Only thread uploads/,
  );

  await service.sendMessage("user-a", thread.id, {
    text: "Use [brief.md](<workspace:assets/brief.md>)",
    attachments: [uploaded.reference],
  });
  assert.equal(runtimeInput.publicText, "Use [brief.md](<workspace:assets/brief.md>)");
  assert.equal(runtimeInput.attachments[0].reference, uploaded.reference);
  assert.match(runtimeInput.text, /Attached "notes_\.txt": files\//);
  assert.match(runtimeInput.text, /Mentioned "brief\.md": .*assets\/brief\.md/);
  const sentMessage = (await service.getThread("user-a", thread.id)).messages[0];
  assert.equal(sentMessage.text, "Use [brief.md](<workspace:assets/brief.md>)");
  assert.equal(sentMessage.attachments[0].reference, uploaded.reference);
  await assert.rejects(
    service.removeUploadedFile("user-a", thread.id, uploaded.reference),
    /attached to a sent message/,
  );
});

test("long upload names keep their extension in workspace files and chat attachments", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const service = new AppWorkspaceService({ workspacePath });
  const thread = await service.createThread("user-a");
  const stem = "meeting-notes-".repeat(15);
  const file = { name: stem + ".txt", data: Buffer.from("minutes") };
  const [shared] = await service.uploadWorkspaceFiles("user-a", "", [file]);
  const [attachment] = await service.uploadFiles("user-a", thread.id, [file]);

  for (const entry of [shared, attachment]) {
    assert.equal(entry.name, stem.slice(0, 176) + ".txt");
    assert.equal(entry.mimeType, "text/plain");
  }
});

test("upload open failure preserves an existing destination file", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const service = new AppWorkspaceService({ workspacePath });
  await service.uploadWorkspaceFiles("user-a", "", [{ name: "notes.txt", data: Buffer.from("original") }]);

  const openError = Object.assign(new Error("Too many open files"), { code: "EMFILE" });
  t.mock.method(fs, "open", async () => { throw openError; });
  await assert.rejects(
    service.uploadWorkspaceFiles("user-a", "", [{ name: "notes.txt", data: Buffer.from("new") }]),
    openError,
  );
  assert.equal(await fs.readFile(path.join(workspacePath, "assets", "notes.txt"), "utf8"), "original");
});

for (const operation of ["browseWorkspaceFiles", "listFiles"]) {
  test(`${operation} skips files removed while listing a directory`, async (t) => {
    const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-directory-list-"));
    t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
    const service = new AppWorkspaceService({ workspacePath });
    const thread = await service.createThread("user-a");
    await service.uploadWorkspaceFiles("user-a", "", [
      { name: "kept.txt", data: Buffer.from("hello") },
      { name: "removed.txt", data: Buffer.from("bye") },
    ]);
    const readdir = fs.readdir;
    t.mock.method(fs, "readdir", async (directory, options) => {
      const entries = await readdir(directory, options);
      if (path.basename(directory) === "assets") await fs.unlink(path.join(directory, "removed.txt"));
      return entries;
    });

    const files = operation === "listFiles"
      ? await service.listFiles("user-a", thread.id)
      : await service.browseWorkspaceFiles("user-a", "");
    assert.deepEqual(files.map((file) => [file.name, file.size]), [["kept.txt", 5]]);
  });
}

test("workspace file operations use the exact path returned by the browser", async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "workspace-paths-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const service = new AppWorkspaceService({ workspacePath });
  const assets = path.join(workspacePath, "assets");
  await fs.mkdir(assets);
  await fs.writeFile(path.join(assets, "notes.txt"), "keep");
  await fs.writeFile(path.join(assets, " notes.txt"), "selected");

  const entries = await service.browseWorkspaceFiles("user-a");
  const selected = entries.find((entry) => entry.name === " notes.txt");
  const file = await service.getWorkspaceFile("user-a", selected.path);
  assert.equal(await fs.readFile(file.absolutePath, "utf8"), "selected");
  await service.removeWorkspaceEntry("user-a", selected.path);
  assert.deepEqual(await fs.readdir(assets), ["notes.txt"]);
});

test("a literal backslash in a POSIX filename is not a directory separator", {
  skip: path.sep === "\\",
}, async (t) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "workspace-paths-"));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const service = new AppWorkspaceService({ workspacePath });
  const assets = path.join(workspacePath, "assets");
  await fs.mkdir(path.join(assets, "a"), { recursive: true });
  await fs.writeFile(path.join(assets, "a", "b.txt"), "keep");
  await fs.writeFile(path.join(assets, "a\\b.txt"), "selected");

  const entries = await service.browseWorkspaceFiles("user-a");
  const selected = entries.find((entry) => entry.name === "a\\b.txt");
  const file = await service.getWorkspaceFile("user-a", selected.path);
  assert.equal(await fs.readFile(file.absolutePath, "utf8"), "selected");
  await service.removeWorkspaceEntry("user-a", selected.path);
  assert.deepEqual(await fs.readdir(assets), ["a"]);
  assert.equal(await fs.readFile(path.join(assets, "a", "b.txt"), "utf8"), "keep");
});

test("workspace file browser manages the real assets filesystem safely", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-browser-"));
  await fs.mkdir(path.join(workspacePath, "assets"), { recursive: true });
  await fs.writeFile(path.join(workspacePath, "assets", "readme.md"), "# Files\n");
  await fs.mkdir(path.join(workspacePath, "assets", "Archive"));
  await fs.writeFile(path.join(workspacePath, ".env"), "OPENAI_API_KEY=secret\n");
  await fs.symlink(
    path.join(workspacePath, ".env"),
    path.join(workspacePath, "assets", "secret-link"),
  );
  const changes = [];
  const service = new AppWorkspaceService({
    workspacePath,
    onChange(change) {
      changes.push(change);
    },
  });

  assert.deepEqual(
    (await service.browseWorkspaceFiles("user-a")).map((entry) => entry.name),
    ["Archive", "readme.md"],
  );

  const folder = await service.createWorkspaceDirectory("user-a", "", "Research");
  assert.equal(folder.path, "Research");
  const [uploaded] = await service.uploadWorkspaceFiles("user-a", folder.path, [{
    name: "notes.txt",
    data: new TextEncoder().encode("hello"),
  }]);
  assert.equal(uploaded.reference, "workspace:assets/Research/notes.txt");
  assert.equal(
    await fs.readFile(
      (await service.getWorkspaceFile("user-a", uploaded.path)).absolutePath,
      "utf8",
    ),
    "hello",
  );

  const renamed = await service.renameWorkspaceEntry(
    "user-a",
    uploaded.path,
    "ideas.txt",
  );
  assert.equal(renamed.path, "Research/ideas.txt");
  const archive = await service.createWorkspaceDirectory("user-a", "", "Moved");
  const moved = await service.moveWorkspaceEntries(
    "user-a",
    [renamed.path],
    archive.path,
  );
  assert.equal(moved[0].path, "Moved/ideas.txt");
  assert.equal(
    await fs.readFile(path.join(workspacePath, "assets", moved[0].path), "utf8"),
    "hello",
  );
  const nested = await service.createWorkspaceDirectory(
    "user-a",
    archive.path,
    "nested",
  );
  await assert.rejects(
    service.moveWorkspaceEntries("user-a", [archive.path], nested.path),
    (error) =>
      error instanceof AppWorkspaceError
      && error.code === "invalid_input"
      && /inside itself/.test(error.message),
  );
  await service.removeWorkspaceEntry("user-a", "Research");
  await service.removeWorkspaceEntry("user-a", "Moved");
  assert.deepEqual(
    changes.map((change) => change.type),
    [
      "workspace.files.changed",
      "workspace.files.changed",
      "workspace.files.changed",
      "workspace.files.changed",
      "workspace.files.changed",
      "workspace.files.changed",
      "workspace.files.changed",
      "workspace.files.changed",
    ],
  );

  await assert.rejects(
    service.browseWorkspaceFiles("user-a", "../"),
    (error) => error instanceof AppWorkspaceError && error.code === "invalid_input",
  );
  await assert.rejects(
    service.getWorkspaceFile("user-a", "../.env"),
    (error) => error instanceof AppWorkspaceError && error.code === "invalid_input",
  );
});

test("sending and removing an attachment are serialized for each thread", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-files-"));
  const store = new ThreadStore();
  let enterRuntime;
  const runtimeEntered = new Promise((resolve) => {
    enterRuntime = resolve;
  });
  let releaseRuntime;
  const runtimeReleased = new Promise((resolve) => {
    releaseRuntime = resolve;
  });
  const service = new AppWorkspaceService({
    workspacePath,
    threadStore: store,
    createAgentRuntime() {
      return {
        async handleThreadMessage(input) {
          enterRuntime();
          await runtimeReleased;
          await store.appendMessages(input.threadDir, [
            new LangMessage("user", input.text, {
              app: {
                text: input.publicText,
                attachments: input.attachments,
              },
            }),
          ]);
          return { responded: false, answer: "" };
        },
      };
    },
  });
  const thread = await service.createThread("user-a");
  const [uploaded] = await service.uploadFiles("user-a", thread.id, [{
    name: "keep.txt",
    data: new TextEncoder().encode("keep"),
  }]);

  const send = service.sendMessage("user-a", thread.id, {
    text: "Keep this",
    attachments: [uploaded.reference],
  });
  await runtimeEntered;
  const remove = service.removeUploadedFile("user-a", thread.id, uploaded.reference);
  releaseRuntime();

  await send;
  await assert.rejects(remove, /attached to a sent message/);
  assert.equal(
    await fs.readFile(
      (await service.getFile("user-a", thread.id, uploaded.reference)).absolutePath,
      "utf8",
    ),
    "keep",
  );
});

test("app file references cannot escape their workspace or cross thread boundaries", async () => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), "app-workspace-files-"));
  const service = new AppWorkspaceService({ workspacePath });
  const first = await service.createThread("user-a");
  const second = await service.createThread("user-a");
  const [uploaded] = await service.uploadFiles("user-a", first.id, [{
    name: "private.txt",
    type: "text/plain",
    data: new TextEncoder().encode("private"),
  }]);

  await assert.rejects(
    service.getFile("user-a", first.id, "workspace:assets/../../secret.txt"),
    (error) => error instanceof AppWorkspaceError && error.code === "invalid_input",
  );
  await assert.rejects(
    service.getFile("user-a", second.id, uploaded.reference),
    (error) => error instanceof AppWorkspaceError && error.code === "not_found",
  );
});
