import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export async function ensureFileParent(filePath) {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
}

export function normalizePath(uri, baseDir = process.cwd()) {
  const value = String(uri || "");
  if (/^file:\//i.test(value)) return fileURLToPath(value);
  // The file:relative shorthand uses a literal path relative to the tool's base directory.
  return path.resolve(baseDir, value.replace(/^file:/, ""));
}
