import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildHost, hostPath } from "./host.mjs";
import { createServer, preview } from "vite";

const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
const built = process.env.HESWE_DESKTOP_BUILT === "1";
const apiUrl = process.env.HESWE_API_URL || "http://127.0.0.1:39900";
const executable = hostPath(built);
const startup = new AbortController();
let renderer;
let child;
let closing;

async function close(code = 0) {
  if (closing) return closing;
  startup.abort();
  closing = (async () => {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolveExit) => child.once("exit", resolveExit));
      child.kill();
      const forceQuit = setTimeout(() => child.kill("SIGKILL"), 5_000);
      forceQuit.unref();
      await exited;
      clearTimeout(forceQuit);
    }
    if (renderer) {
      if (built) {
        await new Promise((resolveClose) => {
          renderer.httpServer.close(resolveClose);
          renderer.httpServer.closeAllConnections();
        });
      } else {
        await renderer.close();
      }
    }
    process.exitCode = code;
  })();
  return closing;
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, () => {
    startup.abort();
    if (renderer) void close();
  });
}

async function waitForApi() {
  const deadline = Date.now() + 60_000;
  while (!startup.signal.aborted && Date.now() < deadline) {
    try {
      const response = await fetch(`${apiUrl}/api/auth/get-session`, {
        signal: AbortSignal.any([startup.signal, AbortSignal.timeout(2_000)]),
      });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      if (startup.signal.aborted) return;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 200));
  }
  if (!startup.signal.aborted) throw new Error("The Heswe AI API did not become ready within 60 seconds.");
}

try {
  if (!built) buildHost(false);
  if (built && (!existsSync(executable) || !existsSync(new URL("../build/index.html", import.meta.url)))) {
    throw new Error("Build the desktop client first with npm run build:desktop.");
  }
  const options = {
    root: desktopRoot,
    configFile: fileURLToPath(new URL("../vite.config.js", import.meta.url)),
  };
  renderer = built ? await preview(options) : await createServer(options);
  if (!built) await renderer.listen();
  await waitForApi();
  if (startup.signal.aborted) {
    await close();
  } else {
    child = spawn(executable, [], {
      cwd: desktopRoot,
      env: { ...process.env, HESWE_DASHBOARD_PORT: process.env.HESWE_DASHBOARD_PORT || "39901" },
      stdio: "inherit",
    });
    child.once("error", (error) => {
      console.error(`Unable to launch Heswe AI desktop: ${error.message}`);
      void close(1);
    });
    child.once("exit", (code) => {
      if (!closing) void close(code ?? 1);
    });
    console.log(`Heswe AI desktop started${built ? " from the built client" : " with live reload"}. Quit the app to stop its local API.`);
  }
} catch (error) {
  console.error(`Unable to start Heswe AI desktop: ${error.message}`);
  await close(1);
}
