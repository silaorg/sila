import assert from "node:assert/strict";
import { test } from "node:test";
import { createProgressReply } from "../src/channels/progress-reply.js";

test("createProgressReply creates one message and edits it through completion", async () => {
  const calls = [];
  const reply = createProgressReply({
    async send(text) {
      calls.push(["send", text]);
      return "message-1";
    },
    async update(id, text) {
      calls.push(["update", id, text]);
    },
  });

  await Promise.all([reply.start(), reply.start()]);
  await reply.sendWorking({ text: "Checking files" });
  await reply.sendFinal("Done");

  assert.deepEqual(calls, [
    ["send", "🤔 Thinking..."],
    ["update", "message-1", "🔄 Working...\n\nChecking files"],
    ["update", "message-1", "Done"],
  ]);
});

test("createProgressReply sends standalone replies when messages cannot be edited", async () => {
  const sent = [];
  const reply = createProgressReply({
    async send(text) {
      sent.push(text);
      return null;
    },
    async update() {
      throw new Error("should not update");
    },
  });

  await reply.sendWorking({ text: "" });
  await reply.sendFinal("Done");

  assert.deepEqual(sent, ["🤔 Thinking...", "🔄 Working...", "Done"]);
});

test("createProgressReply sends the final answer directly when progress never started", async () => {
  const sent = [];
  const reply = createProgressReply({
    async send(text) {
      sent.push(text);
      return null;
    },
    async update() {},
  });

  await reply.sendFinal("Done");

  assert.deepEqual(sent, ["Done"]);
});

test("a final reply waits for an initial post that is still in flight", async () => {
  const posted = Promise.withResolvers();
  const calls = [];
  const reply = createProgressReply({
    send(text) {
      calls.push(["send", text]);
      return posted.promise;
    },
    async update(id, text) {
      calls.push(["update", id, text]);
    },
  });

  const starting = reply.start();
  const finishing = reply.sendFinal("Done");
  posted.resolve(17);
  await Promise.all([starting, finishing]);

  assert.deepEqual(calls, [["send", "🤔 Thinking..."], ["update", 17, "Done"]]);
});

test("a failed initial post still allows a standalone final reply", async () => {
  const posted = Promise.withResolvers();
  const sent = [];
  const reply = createProgressReply({
    async send(text) {
      sent.push(text);
      return sent.length === 1 ? posted.promise : 17;
    },
    async update() { assert.fail("No editable message exists"); },
  });

  const starting = reply.start();
  const finishing = reply.sendFinal("Done");
  posted.reject(new Error("Temporary transport failure"));
  await Promise.all([starting, finishing]);
  assert.deepEqual(sent, ["🤔 Thinking...", "Done"]);
});

test("a final answer edits the replacement progress post after the first post fails", async () => {
  const posted = Promise.withResolvers();
  const sent = [];
  const edited = [];
  const reply = createProgressReply({
    async send(text) {
      sent.push(text);
      if (sent.length === 1) throw new Error("Temporary transport failure");
      return posted.promise;
    },
    async update(id, text) { edited.push([id, text]); },
  });

  await reply.start();
  const working = reply.sendWorking({ text: "Looking" });
  const finishing = reply.sendFinal("Done");
  posted.resolve(17);
  await Promise.all([working, finishing]);

  assert.deepEqual(sent, ["🤔 Thinking...", "🔄 Working...\n\nLooking"]);
  assert.deepEqual(edited, [[17, "Done"]]);
});

test("a failed progress edit leaves the original message available for the answer", async () => {
  const edits = [];
  const reply = createProgressReply({
    async send() { return "original"; },
    async update(id, text) {
      edits.push([id, text]);
      if (edits.length === 1) throw new Error("Temporary edit failure");
    },
  });

  await assert.rejects(reply.sendWorking({ text: "" }), /Temporary edit failure/);
  await reply.sendFinal("Done");
  assert.deepEqual(edits, [["original", "🔄 Working..."], ["original", "Done"]]);
});
