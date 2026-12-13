// Same sandboxed CEF distribution and bundler as Heswe Notes.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

export function hostPath(release) {
  const executable = {
    darwin: "Heswe AI.app/Contents/MacOS/ai_host",
    linux: "ai_host",
    win32: "ai_host.exe",
  }[process.platform];
  return path.resolve(root, process.env.CARGO_TARGET_DIR || "target", release ? "release" : "debug", "bundle", executable);
}

export function buildHost(release) {
  const env = { ...process.env };
  if (process.platform === "darwin" && !env.DEVELOPER_DIR && existsSync("/Library/Developer/CommandLineTools")) {
    env.DEVELOPER_DIR = "/Library/Developer/CommandLineTools";
  }
  const cargo = (...args) => execFileSync("cargo", args, { cwd: root, env, stdio: "inherit" });
  const targets = process.platform === "win32" ? ["--lib"] : ["--bin", "ai_host"];
  if (process.platform === "darwin") targets.push("--bin", "ai-helper");
  const profile = release ? ["--release"] : [];
  cargo("build", "--locked", ...profile, ...targets);
  cargo("run", "--locked", ...profile, "--bin", "package");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildHost(true);
