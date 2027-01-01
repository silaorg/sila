import { describe, it } from "node:test";
import { rejects, strictEqual } from "node:assert";
import {
  PTYShellSessionManager,
  looksInteractiveCommand,
  parseShellControlCommand,
} from "../../src/agent-runtime/pty-shell-session-manager.js";

describe("ptyShellSessionManager helpers", () => {
  it("parses shell control commands", () => {
    strictEqual(parseShellControlCommand("shell start"), "start");
    strictEqual(parseShellControlCommand("shell on"), "start");
    strictEqual(parseShellControlCommand("shell stop"), "stop");
    strictEqual(parseShellControlCommand("shell off"), "stop");
    strictEqual(parseShellControlCommand("shell reset"), "reset");
    strictEqual(parseShellControlCommand("shell status"), "status");
    strictEqual(parseShellControlCommand("echo hi"), null);
  });

  it("detects interactive command prefixes", () => {
    strictEqual(looksInteractiveCommand("vim test.txt"), true);
    strictEqual(looksInteractiveCommand("less README.md"), true);
    strictEqual(looksInteractiveCommand("htop"), true);
    strictEqual(looksInteractiveCommand("npm test"), false);
  });

  it("falls back from invalid numeric limits", () => {
    const manager = new PTYShellSessionManager({
      commandTimeoutMs: -1,
      idleTtlMs: Number.NaN,
      maxOutputBytes: 0,
    });

    strictEqual(manager.commandTimeoutMs > 0, true);
    strictEqual(manager.idleTtlMs > 0, true);
    strictEqual(manager.maxOutputBytes > 0, true);
  });

  function startSession(t, options) {
    const manager = new PTYShellSessionManager(options);
    const session = {
      sessionId: "thread",
      cwd: "/fixture",
      command: { phase: "idle" },
      pty: { write() {}, kill() {} },
    };
    manager.sessions.set(session.sessionId, session);
    t.after(() => manager.stopAll());
    return { manager, session };
  }

  it("stays busy until the terminal sends the complete working directory", async (t) => {
    const { manager, session } = startSession(t);
    const pending = manager.execute(session.sessionId, "cd 'new folder '");
    const { startToken, endToken } = session.command;
    manager.onPtyData(session, `${startToken}\r\n\r\n${endToken}:0:/fixture/new`);
    strictEqual(manager.getStatus(session.sessionId).busy, true);
    strictEqual(session.cwd, "/fixture");

    manager.onPtyData(session, " folder \r\n");
    strictEqual((await pending).cwd, "/fixture/new folder ");
    strictEqual(manager.getStatus(session.sessionId).busy, false);
  });

  it("returns complete characters when terminal output reaches its UTF-8 byte limit", async (t) => {
    const { manager, session } = startSession(t, { maxOutputBytes: 4 });

    for (const [output, expected, truncated] of [
      ["A🦉B", "A", true],
      ["🦉B", "🦉", true],
      ["🦉", "🦉", false],
    ]) {
      const pending = manager.execute(session.sessionId, "show output");
      const { startToken, endToken } = session.command;
      manager.onPtyData(session, `${startToken}\n${output}\n${endToken}:0:/fixture\n`);
      const result = await pending;
      strictEqual(result.stdout, expected);
      strictEqual(result.truncated, truncated);
    }
  });

  it("returns to idle when the terminal rejects a command write", async (t) => {
    const { manager, session } = startSession(t);
    session.pty.write = () => { throw new Error("terminal write failed"); };

    await rejects(manager.execute("thread", "echo hello"), /terminal write failed/);
    strictEqual(manager.getStatus("thread").busy, false);
  });

  it("keeps a replacement shell when the previous shell exits after a reset", () => {
    const manager = new PTYShellSessionManager();
    const previous = { sessionId: "thread", command: { phase: "idle" } };
    const replacement = { sessionId: "thread", command: { phase: "idle" } };
    manager.sessions.set("thread", replacement);

    manager.onPtyExit(previous);
    strictEqual(manager.sessions.get("thread"), replacement);
    manager.onPtyExit(replacement);
    strictEqual(manager.hasSession("thread"), false);
  });
});
