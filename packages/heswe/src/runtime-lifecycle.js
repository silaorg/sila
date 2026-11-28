// A workspace or channel owns its resources from startup through the end of cleanup.
export class RuntimeLifecycle {
  /**
   * @type {{ phase: "stopped" | "running" }
   *   | { phase: "starting", result: Promise<boolean> }
   *   | { phase: "stopping", done: Promise<void> }}
   */
  #state = { phase: "stopped" };

  get phase() {
    return this.#state.phase;
  }

  /** @param {() => Promise<boolean>} start Resolves to true if resources were acquired. */
  async run(start) {
    if (this.#state.phase === "starting") {
      await this.#state.result;
      return;
    }
    if (this.#state.phase !== "stopped") return;

    const result = Promise.resolve().then(start);
    this.#state = { phase: "starting", result };
    try {
      const active = await result;
      if (this.#state.phase === "starting") {
        this.#state = { phase: active ? "running" : "stopped" };
      }
    } catch (error) {
      if (this.#state.phase === "starting") this.#state = { phase: "stopped" };
      throw error;
    }
  }

  /** @param {() => Promise<void>} cleanup */
  async stop(cleanup) {
    const state = this.#state;
    if (state.phase === "stopped") return;
    if (state.phase === "stopping") return state.done;

    // Failed starts clean up their own partial resources before rejecting.
    const ready = state.phase === "starting" ? state.result.catch(() => false) : Promise.resolve(true);
    const done = ready.then(async (active) => {
      if (active) await cleanup();
    }).finally(() => {
      this.#state = { phase: "stopped" };
    });
    this.#state = { phase: "stopping", done };
    return done;
  }
}
