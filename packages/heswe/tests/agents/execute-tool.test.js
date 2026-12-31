import { describe, it } from "node:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { createToolExecuteCommand } from "../../src/agent-runtime/tools/execute-tool.js";

describe("executeTool", () => {
  it("has expected name and description", () => {
    const tool = createToolExecuteCommand();
    strictEqual(tool.name, "execute_command");
    ok(tool.description.includes("Execute"));
  });

  it("executes a command in stateless mode", async () => {
    const tool = createToolExecuteCommand();
    const result = await tool.handler({ command: 'echo "hello world"' });
    strictEqual(result.mode, "stateless");
    strictEqual(result.stdout.trim(), "hello world");
    strictEqual(result.stderr, "");
  });

  it("keeps both output streams and the exit code when a stateless command fails", async () => {
    const tool = createToolExecuteCommand();
    const result = await tool.handler({
      command: 'node -e "console.log(2 + 3); console.error(4 + 4); process.exitCode = 7"',
    });
    deepStrictEqual(result, {
      mode: "stateless",
      stdout: "5\n",
      stderr: "8\n",
      exitCode: 7,
      error: "Command failed with exit code 7",
    });
  });

  it("distinguishes a signal from a nonzero exit", { skip: process.platform === "win32" }, async () => {
    const tool = createToolExecuteCommand();
    const result = await tool.handler({ command: "printf partial; kill -TERM $$" });
    strictEqual(result.stdout, "partial");
    strictEqual(result.signal, "SIGTERM");
    ok(result.error.includes("SIGTERM"));
  });

  it("uses isolated runtime paths for stateless commands", async () => {
    const previousWorkspacePath = process.env.WORKSPACE_PATH;
    const previousThreadPath = process.env.THREAD_PATH;
    const previousSourcePath = process.env.SOURCE_PATH;
    process.env.WORKSPACE_PATH = "/stale/workspace";
    process.env.THREAD_PATH = "/stale/thread";
    process.env.SOURCE_PATH = "/stale/source";

    try {
      const tool = createToolExecuteCommand({
        environment: {
          WORKSPACE_PATH: "/runtime/workspace",
          THREAD_PATH: "/runtime/thread",
        },
      });
      const result = await tool.handler({
        command: "printf '%s|%s|%s' \"$WORKSPACE_PATH\" \"$THREAD_PATH\" \"$SOURCE_PATH\"",
      });
      strictEqual(result.stdout, "/runtime/workspace|/runtime/thread|");
      strictEqual(process.env.WORKSPACE_PATH, "/stale/workspace");
      strictEqual(process.env.THREAD_PATH, "/stale/thread");
      strictEqual(process.env.SOURCE_PATH, "/stale/source");
    } finally {
      restoreEnvironment("WORKSPACE_PATH", previousWorkspacePath);
      restoreEnvironment("THREAD_PATH", previousThreadPath);
      restoreEnvironment("SOURCE_PATH", previousSourcePath);
    }
  });

  it("routes shell control commands to PTY manager", async () => {
    const calls = [];
    const ptyManager = {
      startSession(sessionId) {
        calls.push(["startSession", sessionId]);
        return { status: "started", cwd: "/tmp", shell: "bash" };
      },
      stopSession(sessionId, reason) {
        calls.push(["stopSession", sessionId, reason]);
        return { status: "stopped", reason };
      },
      resetSession(sessionId) {
        calls.push(["resetSession", sessionId]);
        return { status: "reset", cwd: "/tmp", shell: "bash" };
      },
      getStatus(sessionId) {
        calls.push(["getStatus", sessionId]);
        return { running: false };
      },
      hasSession() {
        return false;
      },
    };

    const tool = createToolExecuteCommand({ sessionId: "thread-1", ptyManager });
    const start = await tool.handler({ command: "shell start" });
    strictEqual(start.mode, "pty");
    strictEqual(start.status, "started");

    const status = await tool.handler({ command: "shell status" });
    strictEqual(status.mode, "pty");
    strictEqual(status.running, false);

    const stop = await tool.handler({ command: "shell stop" });
    strictEqual(stop.mode, "pty");
    strictEqual(stop.status, "stopped");

    deepStrictEqual(calls, [
      ["startSession", "thread-1"],
      ["getStatus", "thread-1"],
      ["stopSession", "thread-1", "manual"],
    ]);
  });

  it("blocks interactive commands in active PTY mode", async () => {
    const ptyManager = {
      hasSession() {
        return true;
      },
      async execute() {
        throw new Error("Should not be called for interactive commands");
      },
    };

    const tool = createToolExecuteCommand({ sessionId: "thread-2", ptyManager });
    const result = await tool.handler({ command: "vim test.txt" });
    strictEqual(result.mode, "pty");
    ok(result.error.includes("Interactive terminal programs are blocked"));
  });
});

function restoreEnvironment(name, value) {
  if (typeof value === "string") {
    process.env[name] = value;
  } else {
    delete process.env[name];
  }
}
