import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createChannelFilePath } from "../src/channels/channel-file-store.js";
import { storeSlackFile } from "../src/channels/slack/slack-file-store.js";
import { storeTelegramFile } from "../src/channels/telegram/telegram-file-store.js";

for (const channel of ["slack", "telegram"]) {
  test(`${channel} stores attachments under the thread date without overwriting files`, async (t) => {
    const threadDir = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-attachments-"));
    t.after(() => fs.rm(threadDir, { recursive: true, force: true }));
    const input = {
      threadDir,
      originalName: "../report.txt",
      createdAt: new Date(2026, 9, 7),
    };
    const fileUrl = "https://example.test/attachment";
    const download = async (url, destinationPath) => {
      assert.equal(url, fileUrl);
      await fs.writeFile(destinationPath, "attachment");
    };
    const store = channel === "slack"
      ? () => storeSlackFile({
        ...input,
        fileUrl,
        botUserOAuthToken: "test-token",
        downloadFileToPath: ({ fileUrl, destinationPath, botUserOAuthToken }) => {
          assert.equal(botUserOAuthToken, "test-token");
          return download(fileUrl, destinationPath);
        },
      })
      : () => storeTelegramFile({
        ...input,
        fileId: "test-file",
        telegram: { getFileLink: async () => new URL(fileUrl) },
        downloadFileToPath: download,
      });

    const first = await store();
    const second = await store();
    const directory = path.join(threadDir, "files", "2026", "10", "07");
    assert.equal(first, path.join(directory, ".._report.txt"));
    assert.equal(second, path.join(directory, ".._report_1.txt"));
    assert.equal(await fs.readFile(first, "utf8"), "attachment");
    assert.equal(await fs.readFile(second, "utf8"), "attachment");
  });
}

test("channel filenames leave room for collision suffixes and the extension", async (t) => {
  const threadDir = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-attachments-"));
  t.after(() => fs.rm(threadDir, { recursive: true, force: true }));
  const originalName = "a".repeat(251) + ".txt";
  const input = { threadDir, originalName, createdAt: new Date(2026, 11, 17) };
  const first = await createChannelFilePath(input);
  assert.equal(path.basename(first), originalName);
  await fs.writeFile(first, "first", { flag: "wx" });

  const second = await createChannelFilePath(input);
  assert.equal(path.basename(second), "a".repeat(249) + "_1.txt");
  await fs.writeFile(second, "second", { flag: "wx" });
  assert.equal(await fs.readFile(first, "utf8"), "first");
});

test("attachments skip broken and looping links without following them", async (t) => {
  const threadDir = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-attachments-"));
  t.after(() => fs.rm(threadDir, { recursive: true, force: true }));
  const input = { threadDir, originalName: "report.txt", createdAt: new Date(2026, 9, 7) };
  const first = await createChannelFilePath(input);
  const directory = path.dirname(first);
  await fs.symlink("missing.txt", first);
  await fs.symlink("report_1.txt", path.join(directory, "report_1.txt"));

  const stored = await storeTelegramFile({
    ...input,
    fileId: "report",
    telegram: { getFileLink: async () => new URL("data:text/plain,attachment") },
  });
  assert.equal(path.basename(stored), "report_2.txt");
  assert.equal(await fs.readFile(stored, "utf8"), "attachment");
  assert.equal(await fs.readlink(first), "missing.txt");
});
