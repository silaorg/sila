import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { readDirectoryEntriesOrEmpty } from "./directory-entries.js";

const SKILLS_DIR_NAME = "skills";
const SKILL_FILE_NAME = "SKILL.md";
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const YAML_BLOCK_HEADER = /^[|>](?:[1-9][+-]?|[+-][1-9]?)?(?:[ \t]+#.*)?$/;
const BUILTIN_SKILLS_DIR_PATH = fileURLToPath(new URL("../builtin-skills", import.meta.url));

/**
 * @param {string} workspacePath
 * @param {{ builtinSkillsPath?: string }} [options]
 * @returns {Promise<Array<{name: string; description: string; skillFilePath: string}>>}
 */
export async function loadSkillIndex(workspacePath, options = {}) {
  const builtinSkillsPath = resolveBuiltinSkillsPath(options);
  const builtinSkills = await loadSkillsFromDirectory(builtinSkillsPath);
  const workspaceSkills = await loadSkillsFromDirectory(path.join(workspacePath, SKILLS_DIR_NAME));

  const skillByName = new Map();
  for (const skill of builtinSkills) {
    skillByName.set(skill.name, skill);
  }
  for (const skill of workspaceSkills) {
    skillByName.set(skill.name, skill);
  }

  return Array.from(skillByName.values()).sort((left, right) => left.name.localeCompare(right.name));
}

function resolveBuiltinSkillsPath(options) {
  if (typeof options.builtinSkillsPath === "string" && options.builtinSkillsPath.trim().length) {
    return options.builtinSkillsPath.trim();
  }

  return BUILTIN_SKILLS_DIR_PATH;
}

async function loadSkillsFromDirectory(skillsDirPath) {
  const entries = await readDirectoryEntriesOrEmpty(skillsDirPath);
  const sortedEntries = entries
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name));

  /** @type {Array<{name: string; description: string; skillFilePath: string}>} */
  const skills = [];
  for (const entry of sortedEntries) {
    const skillDirPath = path.join(skillsDirPath, entry.name);
    const skillFilePath = path.join(skillDirPath, SKILL_FILE_NAME);

    try {
      const raw = await fs.readFile(skillFilePath, "utf8");
      const parsed = parseAndValidateSkillFile(raw, entry.name);
      skills.push({
        name: parsed.name,
        description: parsed.description,
        skillFilePath,
      });
    } catch (error) {
      if (error.code === "ENOENT") continue;
      console.warn(`Skipping invalid skill at ${skillFilePath}: ${error.message}`);
    }
  }

  return skills;
}

/**
 * @param {string} baseInstructions
 * @param {Array<{name: string; description: string; skillFilePath: string}>} skills
 */
export function appendSkillCatalogInstructions(baseInstructions, skills) {
  if (!skills.length) {
    return baseInstructions;
  }

  const lines = [
    baseInstructions,
    "",
    "Agent Skills are available in two directories:",
    "- Workspace skills: <workspace root>/skills",
    `- Built-in skills: ${toPosixPath(BUILTIN_SKILLS_DIR_PATH)}`,
    "Use each skill name and description below to decide relevance.",
    "When a skill is relevant, read its SKILL.md with read_document exactly once before acting.",
    "After activation, read referenced files only as needed.",
    "Skip unrelated skills.",
    "Available skills:",
  ];

  for (const skill of skills) {
    lines.push(`- ${skill.name}: ${skill.description} (file: ${toPosixPath(skill.skillFilePath)})`);
  }

  return lines.join("\n");
}

function parseAndValidateSkillFile(rawSkillContent, directoryName) {
  const frontmatter = readFrontmatter(rawSkillContent);
  if (!frontmatter) {
    throw new Error("missing YAML frontmatter");
  }

  const name = String(frontmatter.get("name") ?? "").trim();
  const description = String(frontmatter.get("description") ?? "").trim();

  validateSkillName(name, directoryName);
  validateSkillDescription(description);

  return {
    name,
    description,
  };
}

function readFrontmatter(content) {
  const normalized = content.startsWith("\uFEFF") ? content.slice(1) : content;
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return null;
  }

  // Keep indented block content with the top-level field that owns it.
  const fields = match[1].split(/\r?\n(?=\S)/);
  /** @type {Map<string, string>} */
  const result = new Map();

  for (const field of fields) {
    const fieldMatch = field.match(/^(name|description):[ \t]*(.*)/);
    if (!fieldMatch) continue;

    const [, key, rawValue] = fieldMatch;
    const comment = rawValue.search(/(?:^|[ \t])#/);
    if (YAML_BLOCK_HEADER.test(rawValue.trim()) || (comment >= 0 && /^["']/.test(rawValue))) {
      // In quoted and block scalars a hash can be part of the description.
      const document = parseDocument(field, { schema: "failsafe", prettyErrors: false });
      const value = document.get(key);
      if (document.errors.length || document.warnings.length || typeof value !== "string") {
        throw new Error(`invalid YAML ${key}`);
      }
      result.set(key, value);
    } else {
      // Keep legacy plain descriptions such as "Use when: ..." as text.
      result.set(key, parseYamlScalar(comment < 0 ? rawValue : rawValue.slice(0, comment)));
    }
  }

  return result;
}

function parseYamlScalar(rawValue) {
  const value = rawValue.trim();
  if (value.length < 2) {
    return value;
  }

  const quote = value[0];
  if ((quote !== "\"" && quote !== "'") || value[value.length - 1] !== quote) {
    return value;
  }

  const unwrapped = value.slice(1, -1);
  if (quote === "\"") {
    return unwrapped.replace(/\\"/g, "\"").replace(/\\n/g, "\n");
  }
  return unwrapped.replace(/\\'/g, "'");
}

function validateSkillName(name, directoryName) {
  if (!name.length || name.length > 64) {
    throw new Error("name must be between 1 and 64 characters");
  }
  if (!SKILL_NAME_PATTERN.test(name)) {
    throw new Error(
      "name must use lowercase letters, numbers, and single hyphens without leading/trailing hyphens",
    );
  }
  if (name !== directoryName) {
    throw new Error(`name "${name}" must match the skill directory "${directoryName}"`);
  }
}

function validateSkillDescription(description) {
  if (!description.length || description.length > 1024) {
    throw new Error("description must be between 1 and 1024 characters");
  }
}

function toPosixPath(filePath) {
  return String(filePath).split(path.sep).join("/");
}
