import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createDevEnvironment,
  listRunningDevStacks,
  reserveAvailablePortPair,
} from "./dev.mjs";

function createLockRoot() {
  return mkdtempSync(join(tmpdir(), "heswe-dev-test-"));
}

test("reserves an API-first port pair and exports matching URLs", async (context) => {
  const lockRoot = createLockRoot();
  context.after(() => rmSync(lockRoot, { recursive: true, force: true }));

  const reservation = await reserveAvailablePortPair({
    startingApiPort: 43300,
    lockRoot,
  });
  context.after(reservation.release);

  assert.equal(reservation.apiPort, 43300);
  assert.equal(reservation.dashboardPort, 43301);

  const environment = createDevEnvironment({ ...reservation, worktree: lockRoot, environment: {} });
  assert.equal(environment.HESWE_DEV_HOST, "127.0.0.1");
  assert.equal(environment.HESWE_API_PORT, "43300");
  assert.equal(environment.HESWE_API_URL, "http://127.0.0.1:43300");
  assert.equal(environment.HESWE_DASHBOARD_PORT, "43301");
  assert.equal(environment.HESWE_DASHBOARD_URL, "http://127.0.0.1:43301");
  assert.equal(environment.BETTER_AUTH_URL, "http://127.0.0.1:43301");
  assert.equal(environment.BETTER_AUTH_SECRET.length, 64);
  assert.equal(
    environment.WORKSPACES_PATH,
    join(lockRoot, ".data", "workspaces"),
  );
  assert.equal(
    environment.HESWE_AUTH_DB_PATH,
    join(lockRoot, ".data", "heswe.sqlite"),
  );
});

test("reuses a private random development secret until its data is removed", (context) => {
  const worktree = createLockRoot();
  context.after(() => rmSync(worktree, { recursive: true, force: true }));
  const localSecret = () => createDevEnvironment({
    apiPort: 43300, dashboardPort: 43301, worktree, environment: {},
  }).BETTER_AUTH_SECRET;
  const first = localSecret();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.ok(first === localSecret());
  if (process.platform !== "win32") {
    assert.equal(statSync(join(worktree, ".data", "auth-secret")).mode & 0o777, 0o600);
  }
  rmSync(join(worktree, ".data"), { recursive: true, force: true });
  assert.ok(first !== localSecret());
});

test("API-only mode uses the API origin for authentication", () => {
  const environment = createDevEnvironment({
    apiPort: 43300,
    dashboardPort: 43301,
    dashboardEnabled: false,
    environment: { BETTER_AUTH_SECRET: "explicit-local-auth-secret-123456789" },
  });

  assert.equal(environment.BETTER_AUTH_URL, "http://127.0.0.1:43300");
});

test("preserves explicit runtime storage paths", () => {
  const environment = createDevEnvironment({
    apiPort: 43300,
    dashboardPort: 43301,
    environment: {
      BETTER_AUTH_SECRET: "explicit-local-auth-secret-123456789",
      WORKSPACES_PATH: "/srv/heswe/workspaces",
      HESWE_AUTH_DB_PATH: "/srv/heswe/auth.sqlite",
    },
  });

  assert.equal(
    environment.BETTER_AUTH_SECRET,
    "explicit-local-auth-secret-123456789",
  );
  assert.equal(environment.WORKSPACES_PATH, "/srv/heswe/workspaces");
  assert.equal(environment.HESWE_AUTH_DB_PATH, "/srv/heswe/auth.sqlite");
});

test("a second launcher advances to the next pair", async (context) => {
  const lockRoot = createLockRoot();
  context.after(() => rmSync(lockRoot, { recursive: true, force: true }));

  const first = await reserveAvailablePortPair({
    startingApiPort: 43400,
    lockRoot,
  });
  context.after(first.release);

  const second = await reserveAvailablePortPair({
    startingApiPort: first.apiPort,
    lockRoot,
  });
  context.after(second.release);

  assert.ok(second.apiPort >= first.apiPort + 2);
  assert.equal(second.apiPort % 2, 0);
  assert.equal(second.dashboardPort, second.apiPort + 1);
});

test("reports running stacks only for the current worktree", async (context) => {
  const lockRoot = createLockRoot();
  context.after(() => rmSync(lockRoot, { recursive: true, force: true }));

  const reservation = await reserveAvailablePortPair({
    startingApiPort: 43450,
    lockRoot,
  });

  assert.deepEqual(
    listRunningDevStacks({ lockRoot, worktree: process.cwd() }).map((stack) => ({
      apiUrl: stack.apiUrl,
      dashboardUrl: stack.dashboardUrl,
    })),
    [{
      apiUrl: `http://127.0.0.1:${reservation.apiPort}`,
      dashboardUrl: `http://127.0.0.1:${reservation.dashboardPort}`,
    }],
  );
  assert.deepEqual(
    listRunningDevStacks({ lockRoot, worktree: join(process.cwd(), "other-worktree") }),
    [],
  );

  reservation.release();
  assert.deepEqual(listRunningDevStacks({ lockRoot, worktree: process.cwd() }), []);
});

for (const blockedService of ["API", "dashboard"]) {
  test(`an occupied ${blockedService} port skips the whole pair`, async (context) => {
    const lockRoot = createLockRoot();
    context.after(() => rmSync(lockRoot, { recursive: true, force: true }));

    const initial = await reserveAvailablePortPair({
      startingApiPort: blockedService === "API" ? 43500 : 43550,
      lockRoot,
    });
    initial.release();

    const blocker = createServer();
    await new Promise((resolveListen, rejectListen) => {
      blocker.once("error", rejectListen);
      blocker.listen(
        blockedService === "API" ? initial.apiPort : initial.dashboardPort,
        "127.0.0.1",
        resolveListen,
      );
    });
    context.after(() => blocker.close());

    const next = await reserveAvailablePortPair({
      startingApiPort: initial.apiPort,
      lockRoot,
    });
    context.after(next.release);

    assert.ok(next.apiPort >= initial.apiPort + 2);
    assert.equal(next.dashboardPort, next.apiPort + 1);
  });
}

test("failed environment setup releases the launcher port reservation", (context) => {
  const worktree = createLockRoot();
  context.after(() => rmSync(worktree, { recursive: true, force: true }));
  writeFileSync(join(worktree, ".data"), "not a directory");

  const launcher = fileURLToPath(new URL("./dev.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [launcher, "--api-only"], {
    cwd: worktree,
    env: { ...process.env, BETTER_AUTH_SECRET: "", TMPDIR: worktree, TEMP: worktree, TMP: worktree },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unable to start Heswe AI/);
  assert.deepEqual(readdirSync(join(worktree, "heswe-dev-port-pairs")), []);
});
