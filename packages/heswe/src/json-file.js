import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export function parseJsonFileText(text) {
  return JSON.parse(text.replace(/^\uFEFF/, ""));
}

/**
 * Replaces a JSON file atomically so a crash cannot leave a half-written file.
 *
 * @param {string} filePath
 * @param {unknown} value
 */
export async function writeJsonFile(filePath, value) {
  const temporaryPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  const payload = `${JSON.stringify(value, null, 2)}\n`;

  // Bound the replacement's access by both the existing file and the process umask.
  let mode = 0o666;
  try {
    mode &= (await fs.stat(filePath)).mode;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  try {
    await fs.writeFile(temporaryPath, payload, { encoding: "utf8", flag: "wx", mode });
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}
