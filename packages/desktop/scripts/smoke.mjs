// Run the built client and real CEF window with disposable authentication and workspaces.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { createDevEnvironment, reserveAvailablePortPair } from "../../../scripts/dev.mjs";
import { hostPath } from "./host.mjs";

async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch { /* Waiting for the local service to listen. */ }
    await delay(200);
  }
  throw Error(`Timed out waiting for ${url}`);
}

const root = fileURLToPath(new URL("../", import.meta.url));
const tmp = await mkdtemp(path.join(tmpdir(), "heswe-ai-"));
const pair = await reserveAvailablePortPair();
const env = createDevEnvironment({
  ...pair,
  environment: { ...process.env, WORKSPACES_PATH: path.join(tmp, "workspaces"), HESWE_AUTH_DB_PATH: path.join(tmp, "auth.sqlite") },
});
const api = spawn(process.execPath, [path.resolve(root, "../../node_modules/vite/bin/vite.js"), "dev"], {
  cwd: path.resolve(root, "../web"), env, stdio: "inherit",
});
let renderer, host, browser;
try {
  await waitFor(env.HESWE_API_URL + "/api/auth/get-session");
  Object.assign(process.env, env);
  renderer = await preview({ root });
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  await once(socket, "close");
  host = spawn(hostPath(true), [
    `--remote-debugging-port=${port}`, "--disable-backgrounding-occluded-windows",
    // This short-lived profile must not prompt for access to the user's keychain.
    ...(process.platform === "darwin" ? ["--use-mock-keychain"] : []),
  ], { env: { ...env, HESWE_AI_USER_DATA: path.join(tmp, "profile") }, stdio: "inherit" });
  const exited = once(host, "exit");
  const endpoint = `http://127.0.0.1:${port}`;
  await waitFor(endpoint + "/json/list");
  browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 });
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout: 10000 });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).first().click();
  await page.getByText("New to Heswe AI?", { exact: false }).click();
  await page.getByPlaceholder("Your name").fill("Alex");
  await page.getByPlaceholder("you@company.com").fill("test@example.com");
  await page.getByPlaceholder("At least 8 characters").fill("temporary-test");
  await click("Create account");
  await click("Create workspace");
  await page.locator("form button[type=submit]").click();
  await page.locator(".sidebar-actions button").first().click();
  await button("Add attachments").waitFor();
  if (process.platform === "darwin") {
    assert.ok((await button("Search threads").boundingBox()).x >= 76);
  }
  const input = page.getByRole("textbox", { name: "Message Heswe AI" });
  const composer = page.locator(".composer-box");
  const emptyBox = await composer.boundingBox();
  assert.ok(emptyBox.height < 60);
  assert.equal(await page.locator(".thread-row > button:first-child svg").count(), 0);
  await click("Pin New thread");
  await button("Unpin New thread").waitFor();
  await click("Collapse sidebar");
  await click("Expand sidebar");
  await click("Switch workspace");
  await page.getByRole("menuitemradio").waitFor();
  await page.keyboard.press("End");
  assert.equal(await page.locator(":focus").innerText(), "Sign out");
  await page.keyboard.press("Escape");
  assert.ok(await button("Switch workspace").evaluate(node => node === document.activeElement));
  await click("Search threads");
  await page.getByRole("searchbox").fill("New");
  await page.keyboard.press("Enter");
  await click("Workspace settings");
  await click("Connect");
  await page.locator(".provider-connect-form input").waitFor();
  await click("Preferences");
  await page.getByRole("combobox", { name: "Provider" }).selectOption("mock");
  await click("Save preferences");
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.keyboard.press("Escape");

  await input.fill("Hi!");
  await input.press("Enter");
  await page.getByRole("article", { name: "Heswe AI" }).getByText("Hey!").waitFor();
  assert.ok((await composer.boundingBox()).y > emptyBox.y + 100);
  await input.fill("Are you there?");
  await click("Send");
  await button("Copy response").nth(1).waitFor();
  assert.equal(await page.getByRole("article", { name: "You" }).count(), 2);
  const actionVisibility = () => page.locator(".response-actions").evaluateAll(
    rows => rows.map(row => getComputedStyle(row).opacity),
  );
  if (await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)) {
    await input.hover();
    assert.deepEqual(await actionVisibility(), ["0", "0"]);
    await page.getByRole("article", { name: "Heswe AI" }).first().hover();
    assert.deepEqual(await actionVisibility(), ["1", "0"]);
  }

  await page.setViewportSize({ width: 390, height: 780 });
  await button("Tabs (1)").waitFor();
  assert.ok((await composer.boundingBox()).height >= 90);
  assert.deepEqual(await actionVisibility(), ["1", "1"]);
  await click("Tabs (1)");
  await click("Done");
  await click("Add attachments");
  const handle = page.locator(".mobile-sheet-handle");
  await handle.hover();
  const box = await handle.boundingBox();
  await page.mouse.move(180, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(180, box.y + 120, { steps: 6 });
  await page.mouse.up();
  await handle.waitFor({ state: "hidden" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await click("Add attachments");
  await page.getByRole("menuitem", { name: "Browse workspace files" }).click();
  await page.getByRole("dialog", { name: "Workspace files" }).waitFor();
  await page.keyboard.press("Escape");
  await click("Expand sidebar");
  await click("Workspace settings");
  await click("Model Providers");
  await click("Back to settings");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1100, height: 780 });
  await button("Collapse sidebar").waitFor();
  await button("Add attachments").waitFor();
  assert.deepEqual(errors, []);
  await page.close();
  assert.equal((await exited)[0], 0);
  console.log("CEF workspace, desktop menus, mobile sheets and window close passed.");
} finally {
  await browser?.close();
  if (host?.exitCode === null) host.kill();
  if (renderer) {
    renderer.httpServer.close();
    renderer.httpServer.closeAllConnections();
  }
  api.kill();
  pair.release();
  await rm(tmp, { recursive: true, force: true, maxRetries: 3 });
}
