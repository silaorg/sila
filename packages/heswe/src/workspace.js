import fs from "node:fs/promises";
import path from "node:path";
import { readDirectoryEntriesOrEmpty } from "./directory-entries.js";
import { parseJsonFileText } from "./json-file.js";
import { SlackChannel } from "./channels/slack-channel.js";
import { TelegramChannel } from "./channels/telegram-channel.js";
import { CONFIG_FILE_NAME, readConfig } from "./config.js";
import { resolveWorkspaceLanguageSelection } from "./providers.js";

const CHANNEL_RUNTIME_BY_TYPE = new Map([
  ["slack", SlackChannel],
  ["telegram", TelegramChannel],
]);

export class Workspace {
  /** @type {string} */
  #path;
  /** @type {string} */
  #name = "";
  /** @type {Array<SlackChannel | TelegramChannel>} */
  #channels = [];

  #state = { phase: "stopped" };

  get name() {
    return this.#name;
  }

  get path() {
    return this.#path;
  }

  /**
   * Construct a Workspace instance for the given path. The path should point to the directory containing the workspace's config.json.
   * @param {string} workspacePath
   */
  constructor(workspacePath) {
    this.#path = workspacePath;
  }

  async run() {
    if (this.#state.phase !== "stopped") {
      throw new Error("Workspace is already running");
    }
    const done = this.#start();
    this.#state = { phase: "starting", done };
    try {
      await done;
      if (this.#state.phase === "starting") this.#state = { phase: "running" };
    } catch (error) {
      await this.stop().catch(() => {});
      throw error;
    }
  }

  async #start() {
    const config = await readConfig(this.#path);
    this.#name = config.name;
    await this.logDefaultAgentLanguageSelection();
    await this.runChannels();
    console.log(`Running workspace: ${this.name} at path: ${this.path}`);
  }

  async stop() {
    const state = this.#state;
    if (state.phase === "stopped") return;
    if (state.phase === "stopping") return state.done;

    const started = state.phase === "starting" ? state.done : Promise.resolve();
    // Even a failed start can have registered channels that need stopping.
    const done = started
      .catch(() => {})
      .then(() => this.#stopChannels())
      .finally(() => { this.#state = { phase: "stopped" }; });
    this.#state = { phase: "stopping", done };
    return done;
  }

  async #stopChannels() {
    const channels = this.#channels.splice(0);
    const results = await Promise.allSettled(channels.map((channel) => channel.stop()));

    const failures = results
      .filter((result) => result.status === "rejected")
      .map((result) => result.reason);
    if (failures.length) {
      throw new AggregateError(failures, "Failed to stop all workspace channels.");
    }
  }

  async runChannels() {
    const channelsDir = path.join(this.#path, "channels");
    const channelDirEntries = await readDirectoryEntriesOrEmpty(channelsDir);

    for (const entry of channelDirEntries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const channelPath = path.join(channelsDir, entry.name);
      const configPath = path.join(channelPath, CONFIG_FILE_NAME);
      const channelConfig = await readJsonFileOrNull(configPath);

      if (!channelConfig) {
        continue;
      }

      const channelType = typeof channelConfig.channel === "string" ? channelConfig.channel : "";
      const ChannelRuntime = CHANNEL_RUNTIME_BY_TYPE.get(channelType);
      if (!ChannelRuntime) {
        console.warn(`Skipping unsupported channel type "${channelType || "unknown"}" at ${channelPath}.`);
        continue;
      }

      const channel = new ChannelRuntime(channelPath, channelConfig);
      this.#channels.push(channel);
      await channel.run();
    }

    console.log(`Loaded ${this.#channels.length} channel(s).`);
  }

  async logDefaultAgentLanguageSelection() {
    try {
      const selection = await resolveWorkspaceLanguageSelection(this.#path);
      console.log(`Default agent language model: ${selection.provider}/${selection.model}`);
    } catch (error) {
      console.log(`Default agent language model unavailable: ${error.message}`);
    }
  }
}

async function readJsonFileOrNull(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }

  try {
    return parseJsonFileText(raw);
  } catch {
    throw new Error(`Invalid JSON in ${filePath}`);
  }
}
