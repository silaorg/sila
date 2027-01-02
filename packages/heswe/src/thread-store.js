import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { LangMessage } from "aiwrapper";

export const THREAD_MESSAGES_FILE_NAME = "messages.jsonl";
export const LEGACY_THREAD_MESSAGES_FILE_NAME = "messages.json";

export class ThreadStore {
  async loadAgentHistory(threadDir) {
    const messages = [];
    let checkpoint = null;
    for (const event of await this.loadEvents(threadDir)) {
      if (event.type === "message") messages.push(deserializeThreadMessage(event.message));
      if (event.type === "compression") {
        if (typeof event.summary !== "string" || !event.summary.trim()
          || !Number.isSafeInteger(event.throughMessageCount)
          || event.throughMessageCount < 1
          || event.throughMessageCount < (checkpoint?.throughMessageCount ?? 0)
          || event.throughMessageCount > messages.length) {
          throw new Error(`Invalid compression checkpoint in ${path.join(threadDir, THREAD_MESSAGES_FILE_NAME)}.`);
        }
        checkpoint = { summary: event.summary, throughMessageCount: event.throughMessageCount };
      }
    }
    return { messages, checkpoint };
  }

  async loadMessages(threadDir) {
    const events = await this.loadEvents(threadDir);
    return events
      .filter((event) => event.type === "message")
      .map((event) => deserializeThreadMessage(event.message));
  }

  async loadEvents(threadDir) {
    const primaryPath = path.join(threadDir, THREAD_MESSAGES_FILE_NAME);
    const primaryRaw = await readFileOrNull(primaryPath);
    if (typeof primaryRaw === "string") {
      return parseThreadEvents(primaryRaw, primaryPath, THREAD_MESSAGES_FILE_NAME);
    }

    if (!await migrateLegacyHistory(threadDir, primaryPath)) return [];

    const migrated = await fs.readFile(primaryPath, "utf8");
    return parseThreadEvents(migrated, primaryPath, THREAD_MESSAGES_FILE_NAME);
  }

  async appendMessages(threadDir, messages) {
    const events = Array.from(messages, createMessageEvent);
    await appendEvents(threadDir, events);
    return events;
  }

  async appendEvent(threadDir, event) {
    const normalized = createEvent(event);
    await appendEvents(threadDir, [normalized]);
    return normalized;
  }
}

async function appendEvents(threadDir, events) {
  if (!events.length) {
    return;
  }

  await fs.mkdir(threadDir, { recursive: true });
  const filePath = path.join(threadDir, THREAD_MESSAGES_FILE_NAME);
  const payload = `${events.map((event) => JSON.stringify(event)).join("\n")}\n`;
  try {
    await completeFinalRecord(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      await migrateLegacyHistory(threadDir, filePath);
    } else if (error.code !== "EACCES") {
      throw error;
    }
    // A write-only history can still receive events, although its boundary cannot be inspected.
  }
  await fs.appendFile(filePath, payload, { mode: 0o600 });
}

async function completeFinalRecord(filePath) {
  const file = await fs.open(filePath, "r+");
  try {
    const { size } = await file.stat();
    if (size === 0) return;
    const last = Buffer.alloc(1);
    await file.read(last, 0, 1, size - 1);
    if (last[0] === 0x0a) return;

    // A complete final JSON record can omit its newline. An incomplete write cannot be repaired this way.
    const snapshot = await file.readFile();
    if (!snapshot.length || snapshot.at(-1) === 0x0a) return;
    parseThreadEvents(snapshot.toString("utf8"), filePath, THREAD_MESSAGES_FILE_NAME);
    // Concurrent writers that saw this same boundary each write the same byte at the same offset.
    await file.write("\n", snapshot.length);
  } finally {
    await file.close();
  }
}

async function migrateLegacyHistory(threadDir, primaryPath) {
  const legacyPath = path.join(threadDir, LEGACY_THREAD_MESSAGES_FILE_NAME);
  const raw = await readFileOrNull(legacyPath);
  if (raw === null) return false;

  const messages = parseLegacyThreadMessages(raw, legacyPath, LEGACY_THREAD_MESSAGES_FILE_NAME);
  const payload = messages.map((message) => `${JSON.stringify(createMessageEvent(message))}\n`).join("");
  const temporaryPath = `${primaryPath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, payload, { flag: "wx", mode: 0o600 });
    // Publish the complete history only if a concurrent migration hasn't already won.
    try {
      await fs.link(temporaryPath, primaryPath);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  } finally {
    await fs.rm(temporaryPath, { force: true });
  }
  return true;
}

async function readFileOrNull(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function parseThreadEvents(raw, filePath, fileName) {
  const trimmed = raw.trim();
  if (!trimmed.length) {
    return [];
  }

  if (trimmed.startsWith("[")) {
    const end = findLegacyArrayEnd(trimmed);
    const legacy = parseLegacyThreadMessages(trimmed.slice(0, end), filePath, fileName);
    const appended = trimmed.slice(end);
    return legacy.map(createLegacyMessageEvent).concat(parseEventLines(appended, filePath, fileName, legacy.length));
  }

  return parseEventLines(trimmed, filePath, fileName);
}

function findLegacyArrayEnd(raw) {
  let depth = 0;
  // Skip complete JSON strings, including escaped quotes, when counting brackets.
  for (const token of raw.matchAll(/"(?:[^"\\]|\\.)*"|\[|\]/g)) {
    if (token[0] === "[") depth++;
    if (token[0] === "]" && --depth === 0) return token.index + 1;
  }
  return raw.length; // Let JSON.parse report the incomplete array.
}

function parseEventLines(raw, filePath, fileName, offset = 0) {
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line, index) => {
      try {
        return normalizeStoredRecord(JSON.parse(line));
      } catch (error) {
        throw invalidHistoryError(fileName, filePath, error, offset + index + 1);
      }
    });
}

function parseLegacyThreadMessages(raw, filePath, fileName) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw invalidHistoryError(fileName, filePath, error);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid ${fileName} at ${filePath}: expected an array.`);
  }

  try {
    return parsed.map((item) => {
      deserializeThreadMessage(item);
      return serializeThreadMessage(item);
    });
  } catch (error) {
    throw invalidHistoryError(fileName, filePath, error);
  }
}

function normalizeStoredRecord(record) {
  if (record?.type === "message") {
    deserializeThreadMessage(record.message);
    return record;
  }

  if (record && typeof record === "object" && typeof record.type === "string") {
    return record;
  }

  deserializeThreadMessage(record);
  return createLegacyMessageEvent(record);
}

function createMessageEvent(message) {
  return createEvent({
    type: "message",
    message: serializeThreadMessage(message),
  });
}

function createLegacyMessageEvent(message) {
  return {
    type: "message",
    id: null,
    at: null,
    message: serializeThreadMessage(message),
  };
}

function createEvent(event) {
  if (!event || typeof event !== "object" || typeof event.type !== "string" || !event.type) {
    throw new Error("thread event must contain a non-empty type");
  }
  return {
    ...event,
    id: typeof event.id === "string" && event.id ? event.id : randomUUID(),
    at: typeof event.at === "string" && event.at ? event.at : new Date().toISOString(),
  };
}

function deserializeThreadMessage(item) {
  if (!item || typeof item !== "object" || typeof item.role !== "string" || !Array.isArray(item.items)) {
    throw new Error("message must contain a string role and an items array");
  }
  return new LangMessage(item.role, item.items, item.meta);
}

function serializeThreadMessage(message) {
  const serialized = {
    role: message.role,
    items: message.items,
  };
  if (message.meta !== undefined) {
    serialized.meta = message.meta;
  }
  return serialized;
}

function invalidHistoryError(fileName, filePath, error, record) {
  const location = `Invalid ${fileName} at ${filePath}` + (record ? `, record ${record}` : "");
  // JSON parser errors can quote private messages, even when logged only as a cause.
  if (error instanceof SyntaxError) return new Error(`${location}: malformed JSON.`);
  return new Error(`${location}: ${error.message}`, { cause: error });
}
