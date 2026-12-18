import path from "node:path";
import { z as aiZ } from "aiwrapper";
import { PTYShellSessionManager } from "./pty-shell-session-manager.js";
import { createChatAgent } from "./chat-agent.js";
import { createCompressedLanguageProvider } from "./context-compression.js";
import { enqueueSerialTask } from "../serial-task-queue.js";
import { ThreadStore } from "../thread-store.js";

/**
 * @param {{
 *  threadDir: string;
 *  threadId: string;
 *  lang: import("aiwrapper").LanguageProvider;
 *  ptyManager: PTYShellSessionManager;
 *  defaultCwd?: string;
 *  customTools?: Array<any>;
 *  environment?: Record<string, string>;
 *  threadStore?: ThreadStore;
 *  sendTelegramFile?: (payload: { path: string; kind: "photo" | "video" | "audio" | "voice" | "document"; caption?: string }) => Promise<any>;
 *  sendSlackFile?: (payload: { path?: string; files?: Array<{ path: string; filename?: string; title?: string }>; title?: string; comment?: string }) => Promise<any>;
 *  onAssistantLoopMessage?: (payload: { text: string; toolNames: string[] }) => Promise<void>;
 *  onAssistantProgress?: (payload: { text: string; toolNames: string[]; tools: Array<{ name: string; arguments?: Record<string, unknown> }> }) => Promise<void>;
 *  onAssistantResponding?: () => Promise<void>;
 *  alwaysRespond?: boolean;
 *  providerId?: string;
 *  compressionWindowTokens?: number;
 *  instructions: string;
 * }} options
 * @param {{ userId: string; text: string; publicText?: string; attachments?: Array<Record<string, unknown>> }} input
 * @returns {Promise<{ responded: boolean; answer: string }>}
 */
export async function processThreadMessage(options, input) {
  const {
    threadDir,
    threadId,
    lang,
    onAssistantResponding,
    onAssistantLoopMessage,
    onAssistantProgress,
  } = options;
  const instructions = requireInstructions(options.instructions, "processThreadMessage");
  const threadStore = options.threadStore ?? new ThreadStore();
  const alwaysRespond = options.alwaysRespond === true;
  const agent = createChatAgent(lang, {
    ...options,
    defaultCwd: options.defaultCwd ?? process.cwd(),
    environment: normalizeEnvironment(options.environment),
  });
  const history = await threadStore.loadAgentHistory(threadDir);
  agent.messages.push(...history.messages);
  agent.messages.instructions = instructions;
  console.log(
    `[thread ${threadId}] user message received (${input.text.length} chars)`,
  );
  agent.messages.addUserMessage(`<@${input.userId}>: ${input.text}`);
  const userMessage = agent.messages[agent.messages.length - 1];
  if (input.publicText !== undefined || input.attachments?.length) {
    userMessage.meta = {
      ...(userMessage.meta ?? {}),
      app: {
        text: input.publicText ?? input.text,
        attachments: Array.isArray(input.attachments) ? input.attachments : [],
      },
    };
  }
  await threadStore.appendMessages(threadDir, [
    userMessage,
  ]);

  const shouldSendReply = alwaysRespond
    || await decideShouldRespond(lang, agent);
  if (!shouldSendReply) {
    console.log(`[thread ${threadId}] assistant: [no response]`);
    return { responded: false, answer: "" };
  }

  if (onAssistantResponding) {
    await onAssistantResponding();
  }

  let persistedMessageCount = agent.messages.length;
  async function persistMessages() {
    await threadStore.appendMessages(threadDir, agent.messages.slice(persistedMessageCount));
    persistedMessageCount = agent.messages.length;
  }
  agent.setLanguageProvider(createCompressedLanguageProvider({
    lang,
    providerId: options.providerId,
    checkpoint: history.checkpoint,
    windowTokens: options.compressionWindowTokens,
    async onCheckpoint(checkpoint) {
      // Tool steps covered by a checkpoint must reach disk before the checkpoint does.
      await persistMessages();
      await threadStore.appendEvent(threadDir, { type: "compression", ...checkpoint });
      console.log(`[thread ${threadId}] context compressed (${checkpoint.tokensBefore} -> ${checkpoint.tokensAfter} estimated tokens)`);
    },
  }));
  const loopLogger = subscribeToAgentLoopLogs(
    threadId,
    agent,
    onAssistantLoopMessage,
    onAssistantProgress,
  );
  let result;
  try {
    result = await agent.run([]);
  } catch (error) {
    loopLogger.flushPending();
    throw error;
  } finally {
    loopLogger.unsubscribe();
    try {
      await persistMessages();
    } finally {
      await loopLogger.waitForPending();
    }
  }
  const answer = typeof result?.answer === "string" ? result.answer.trim() : "";
  console.log(
    `[thread ${threadId}] assistant response completed (${answer.length} chars)`,
  );

  return {
    responded: true,
    answer,
  };
}

export class InProcessChatAgentRuntime {
  /** @type {import("aiwrapper").LanguageProvider} */
  #lang;
  /** @type {string | undefined} */
  #providerId;
  /** @type {string} */
  #instructions;
  /** @type {null | ((input: { threadId: string; threadDir: string }) => Promise<string>)} */
  #loadInstructions = null;
  /** @type {null | ((input: { threadId: string; threadDir: string }) => Promise<Array<any>>)} */
  #loadTools = null;
  /** @type {null | ((input: { threadId: string; threadDir: string }) => Promise<Record<string, string>>)} */
  #loadEnvironment = null;
  /** @type {ThreadStore} */
  #threadStore;
  /** @type {boolean} */
  #alwaysRespond;
  /** @type {number | undefined} */
  #compressionWindowTokens;
  /** @type {Map<string, PTYShellSessionManager>} */
  #ptyManagersByThread = new Map();
  #turns = new Map();
  #stopPromise = null;

  /**
   * @param {{
   *  lang: import("aiwrapper").LanguageProvider;
   *  instructions: string;
   *  loadInstructions?: (input: { threadId: string; threadDir: string }) => Promise<string>;
   *  loadTools?: (input: { threadId: string; threadDir: string }) => Promise<Array<any>>;
   *  loadEnvironment?: (input: { threadId: string; threadDir: string }) => Promise<Record<string, string>>;
   *  defaultCwd?: string;
   *  threadStore?: ThreadStore;
   *  alwaysRespond?: boolean;
   *  providerId?: string;
   *  compressionWindowTokens?: number;
   * }} options
   */
  constructor(options) {
    this.#lang = options.lang;
    this.#providerId = options.providerId;
    this.#threadStore = options.threadStore instanceof ThreadStore ? options.threadStore : new ThreadStore();
    this.#alwaysRespond = options.alwaysRespond === true;
    this.#compressionWindowTokens = options.compressionWindowTokens;
    this.#instructions = requireInstructions(options.instructions, "InProcessChatAgentRuntime");
    if (typeof options.loadInstructions === "function") {
      this.#loadInstructions = options.loadInstructions;
    }
    if (typeof options.loadTools === "function") {
      this.#loadTools = options.loadTools;
    }
    if (typeof options.loadEnvironment === "function") {
      this.#loadEnvironment = options.loadEnvironment;
    }
  }

  /**
   * @param {{
   *  threadId: string;
   *  threadDir: string;
   *  userId: string;
   *  text: string;
   *  publicText?: string;
   *  attachments?: Array<Record<string, unknown>>;
   *  sendTelegramFile?: (payload: { path: string; kind: "photo" | "video" | "audio" | "voice" | "document"; caption?: string }) => Promise<any>;
   *  sendSlackFile?: (payload: { path?: string; files?: Array<{ path: string; filename?: string; title?: string }>; title?: string; comment?: string }) => Promise<any>;
   *  onAssistantLoopMessage?: (payload: { text: string; toolNames: string[] }) => Promise<void>;
   *  onAssistantProgress?: (payload: { text: string; toolNames: string[]; tools: Array<{ name: string; arguments?: Record<string, unknown> }> }) => Promise<void>;
   *  onAssistantResponding?: () => Promise<void>;
   * }} input
   * @returns {Promise<{ responded: boolean; answer: string }>}
   */
  async handleThreadMessage(input) {
    if (this.#stopPromise) throw new Error("Agent runtime is stopping.");
    const threadDir = path.resolve(input.threadDir);
    return enqueueSerialTask(this.#turns, threadDir, () => this.#processTurn(input, threadDir));
  }

  async #processTurn(input, threadDir) {
    const runtimeInput = {
      threadId: input.threadId,
      threadDir: input.threadDir,
    };
    const [instructions, customTools, environment] = await Promise.all([
      this.#resolveInstructions(runtimeInput),
      this.#resolveTools(runtimeInput),
      this.#resolveEnvironment(runtimeInput),
    ]);
    this.#pruneInactivePtyManagers();
    const ptyManager = this.#ptyManagersByThread.get(threadDir)
      ?? new PTYShellSessionManager({ defaultCwd: threadDir, environment });
    this.#ptyManagersByThread.set(threadDir, ptyManager);

    try {
      return await processThreadMessage({
        threadId: input.threadId,
        threadDir: input.threadDir,
        lang: this.#lang,
        providerId: this.#providerId,
        ptyManager,
        defaultCwd: input.threadDir,
        customTools,
        environment,
        threadStore: this.#threadStore,
        sendTelegramFile: input.sendTelegramFile,
        sendSlackFile: input.sendSlackFile,
        onAssistantLoopMessage: input.onAssistantLoopMessage,
        onAssistantProgress: input.onAssistantProgress,
        onAssistantResponding: input.onAssistantResponding,
        alwaysRespond: this.#alwaysRespond,
        compressionWindowTokens: this.#compressionWindowTokens,
        instructions,
      }, input);
    } finally {
      if (
        !ptyManager.hasActiveSessions()
        && this.#ptyManagersByThread.get(threadDir) === ptyManager
      ) {
        this.#ptyManagersByThread.delete(threadDir);
      }
    }
  }

  async #resolveInstructions(input) {
    if (!this.#loadInstructions) {
      return this.#instructions;
    }

    const loaded = await this.#loadInstructions(input);
    return requireInstructions(loaded, "InProcessChatAgentRuntime.loadInstructions");
  }

  async #resolveTools(input) {
    if (!this.#loadTools) {
      return [];
    }

    const loaded = await this.#loadTools(input);
    return Array.isArray(loaded) ? loaded : [];
  }

  async #resolveEnvironment(input) {
    if (!this.#loadEnvironment) {
      return {};
    }
    return normalizeEnvironment(await this.#loadEnvironment(input));
  }

  stop() {
    this.#stopPromise ??= this.#drainAndStop().finally(() => { this.#stopPromise = null; });
    return this.#stopPromise;
  }

  async #drainAndStop() {
    await Promise.allSettled(this.#turns.values());
    const managers = Array.from(this.#ptyManagersByThread.values());
    this.#ptyManagersByThread.clear();
    await Promise.all(managers.map((manager) => manager.stopAll()));
  }

  #pruneInactivePtyManagers() {
    for (const [threadDir, manager] of this.#ptyManagersByThread) {
      if (!this.#turns.has(threadDir) && !manager.hasActiveSessions()) {
        this.#ptyManagersByThread.delete(threadDir);
      }
    }
  }
}

function normalizeEnvironment(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, entry]) => name && typeof entry === "string"),
  );
}

function requireInstructions(instructions, contextName) {
  if (typeof instructions !== "string" || !instructions.trim().length) {
    throw new Error(`${contextName} requires explicit non-empty instructions.`);
  }
  return instructions;
}

function subscribeToAgentLoopLogs(
  threadId,
  agent,
  onAssistantLoopMessage,
  onAssistantProgress,
) {
  let pendingAssistantIdx = null;
  let pendingAssistantMessage = null;
  let pendingLoopSends = Promise.resolve();
  let pendingProgressSends = Promise.resolve();
  let lastProgressSignature = "";

  function flushPending() {
    if (pendingAssistantMessage == null) {
      return;
    }

    const payload = getIntermediateAssistantPayload(pendingAssistantMessage);
    pendingAssistantIdx = null;
    pendingAssistantMessage = null;

    if (!payload?.text) {
      return;
    }

    console.log(formatIntermediateAssistantLog(threadId, payload));
    if (typeof onAssistantLoopMessage === "function") {
      pendingLoopSends = pendingLoopSends
        .then(() => onAssistantLoopMessage({
          text: payload.text,
          toolNames: payload.toolNames,
        }))
        .catch((error) => {
          console.error(`[thread ${threadId}] failed to send assistant loop message:`, error);
        });
    }
  }

  const unsubscribe = agent.subscribe((event) => {
    if (event?.type !== "streaming") {
      return;
    }

    const streamIdx = Number(event.data?.idx);
    const message = event.data?.msg;

    if (pendingAssistantMessage != null && streamIdx !== pendingAssistantIdx) {
      flushPending();
    }

    if (message?.role !== "assistant") {
      return;
    }

    const progressPayload = getIntermediateAssistantPayload(message);
    if (
      progressPayload?.toolNames.length
      && typeof onAssistantProgress === "function"
    ) {
      const signature = `${streamIdx}:${JSON.stringify(progressPayload.tools)}`;
      if (signature !== lastProgressSignature) {
        lastProgressSignature = signature;
        pendingProgressSends = pendingProgressSends
          .then(() => onAssistantProgress(progressPayload))
          .catch((error) => {
            console.error(`[thread ${threadId}] failed to publish assistant progress:`, error);
          });
      }
    }

    pendingAssistantIdx = streamIdx;
    pendingAssistantMessage = message;
  });

  return {
    unsubscribe,
    flushPending,
    waitForPending() {
      return Promise.all([pendingLoopSends, pendingProgressSends]);
    },
  };
}

function getIntermediateAssistantPayload(message) {
  const text = typeof message?.text === "string" ? message.text.trim() : "";
  const tools = Array.isArray(message.toolRequests)
    ? message.toolRequests
      .filter((tool) => typeof tool?.name === "string")
      .map((tool) => ({
        name: tool.name,
        arguments: tool.arguments,
      }))
    : [];
  if (!text && !tools.length) {
    return null;
  }
  return { text, toolNames: tools.map((tool) => tool.name).filter(Boolean), tools };
}

function formatIntermediateAssistantLog(threadId, payload) {
  const { text, toolNames } = payload;
  const toolSuffix = toolNames.length ? ` [tools: ${toolNames.join(", ")}]` : "";
  return `[thread ${threadId}] assistant loop (${text.length} chars)${toolSuffix}`;
}

async function decideShouldRespond(lang, agent) {
  if (!lang || agent.messages.length === 0) {
    return true;
  }

  const history = agent.messages.slice(-6);
  // This classification needs only a preview, even when the last message is huge.
  const historyText = history.map((message) => {
    const text = message.text;
    const preview = text.length > 1_000 ? `${text.slice(0, 500)}\n[…]\n${text.slice(-500)}` : text;
    return `${message.role}: ${preview}`;
  }).join("\n\n");

  const decisionSchema = aiZ.object({
    respond: aiZ
      .boolean()
      .describe("Whether the assistant should respond to the last user message."),
  });

  const decisionPrompt = `
You are deciding whether an assistant should respond to the latest user message in a chat.

Rules:
- Return false for short acknowledgements like "ok", "thanks", "got it", unless user asks a follow-up.
- Return true when user asks a question, requests work, or starts a new topic.
- When unsure, return true.

Conversation history:
${historyText}
`;

  try {
    const decision = await lang.askForObject(decisionPrompt, decisionSchema);
    return decision?.object?.respond !== false;
  } catch (error) {
    console.error("Failed to run respond/no-respond decision; defaulting to respond:", error);
    return true;
  }
}
