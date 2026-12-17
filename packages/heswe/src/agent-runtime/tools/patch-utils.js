export function stripCodeFence(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed.startsWith("```") || trimmed === "```") {
    return trimmed;
  }

  const withoutFirstLine = trimmed.replace(/^```[^\n]*\n/, "");
  const closingIndex = withoutFirstLine.lastIndexOf("\n```");
  if (closingIndex !== -1) {
    return withoutFirstLine.slice(0, closingIndex).trim();
  }
  return withoutFirstLine.trim();
}

export function parseFilePatches(rawPatch) {
  const lines = stripCodeFence(rawPatch).split("\n");
  const grouped = new Map();
  let filePath = "";
  let index = 0;

  function readUntil(delimiter) {
    const start = index;
    while (index < lines.length && lines[index].replace(/\r$/, "") !== delimiter) {
      index++;
    }
    if (index === lines.length) {
      throw new Error(`Incomplete patch for ${filePath}: missing ${delimiter}`);
    }
    const content = lines.slice(start, index).join("\n").replace(/\r$/, "");
    index++;
    return content;
  }

  while (index < lines.length) {
    const line = lines[index++].trim();
    if (!line || line.startsWith("```")) continue;
    if (line !== "<<<<<<< SEARCH") {
      filePath = line;
      continue;
    }
    if (!filePath) throw new Error("Missing file path before SEARCH block.");

    const search = readUntil("=======");
    const replace = readUntil(">>>>>>> REPLACE");
    if (!grouped.has(filePath)) grouped.set(filePath, []);
    grouped.get(filePath).push({ search, replace });
  }

  if (grouped.size === 0) {
    throw new Error("No file paths found in patch. Format must be: path + SEARCH/REPLACE blocks.");
  }
  return Array.from(grouped, ([path, blocks]) => ({ path, blocks }));
}
