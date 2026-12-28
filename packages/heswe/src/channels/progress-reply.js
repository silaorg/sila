import { formatWorkingMessage } from "./channel-utils.js";

/**
 * Manages the single editable progress message used by chat channels.
 *
 * @param {{
 *  send: (text: string) => Promise<string | number | null>;
 *  update: (id: string | number, text: string) => Promise<void>;
 * }} transport
 */
export function createProgressReply(transport) {
  /** @type {Promise<string | number | null> | null} */
  let editableMessage = null;

  function start() {
    editableMessage ??= transport.send("🤔 Thinking...").catch((error) => {
      console.warn("Failed to post initial progress message:", error);
      return null;
    });
    return editableMessage;
  }

  async function updateOrSend(text, message) {
    const id = await message;
    if (id === null) return transport.send(text);
    await transport.update(id, text);
    return id;
  }

  return {
    start,
    async sendWorking(payload) {
      const previous = start();
      const pending = updateOrSend(formatWorkingMessage(payload.text), previous);
      // Keep the last editable ID if this update fails, but notify the caller.
      editableMessage = pending.catch(() => previous);
      await pending;
    },
    async sendFinal(answer) {
      await updateOrSend(answer, editableMessage);
    },
  };
}
