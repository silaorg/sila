#!/usr/bin/env node

import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const lines = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

let ignoreStop = false;

lines.on("line", async (line) => {
  const request = JSON.parse(line);
  if (request.method === "handleThreadMessage") {
    if (request.input.text === "__ignore_stop__") ignoreStop = true;
    if (request.input.text === "__final_output__") {
      process.stdout.write(JSON.stringify({
        type: "response",
        requestId: request.id,
        ok: true,
        result: { responded: true, answer: "Last response" },
      }), () => process.exit(0));
      return;
    }
    if (request.input.text === "__crash__") {
      process.stdout.write('{"incomplete":', () => process.exit(17));
      return;
    }
    if (request.input.text === "__error__") {
      write({
        type: "response",
        requestId: request.id,
        ok: false,
        error: {
          name: "TestAgentError",
          message: "Agent request failed",
          code: "test_failure",
        },
      });
      return;
    }
    write({
      type: "event",
      requestId: request.id,
      name: "assistant-responding",
    });
    if (request.input.text === "__delayed_response__") await delay(80);
    write({
      type: "event",
      requestId: request.id,
      name: "assistant-progress",
      payload: {
        text: "Working",
        toolNames: ["execute_command"],
        tools: [{
          name: "execute_command",
          arguments: { command: "pwd" },
        }],
      },
    });
    if (request.input.text === "__exit_after_progress__") {
      process.stdout.write("", () => process.exit(17));
      return;
    }
    write({
      type: "response",
      requestId: request.id,
      ok: true,
      result: {
        responded: true,
        answer: request.input.text,
        leakedApiSecret: Boolean(process.env.BETTER_AUTH_SECRET),
        hasProviderKey: process.env.OPENAI_API_KEY === "provider-key",
      },
    });
    return;
  }

  if (request.method === "stop") {
    if (ignoreStop) return;
    write({
      type: "response",
      requestId: request.id,
      ok: true,
      result: { stopped: true },
    });
    lines.close();
    process.exitCode = 0;
  }
});

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}
