import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { appendSkillCatalogInstructions, loadSkillIndex } from "../src/skills.js";

test("loadSkillIndex returns valid skills and skips invalid ones", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-skills-"));
  const workspaceDir = path.join(tempRoot, "workspace");
  const skillsDir = path.join(workspaceDir, "skills");

  await fs.mkdir(path.join(skillsDir, "broken-skill", "SKILL.md"), { recursive: true });
  await fs.mkdir(path.join(skillsDir, "code-review"), { recursive: true });
  await fs.writeFile(
    path.join(skillsDir, "code-review", "SKILL.md"),
    [
      "---",
      "name: code-review",
      "description: Reviews code changes for bugs and regressions when users ask for review help.",
      "---",
      "",
      "# Code Review",
      "Use this skill for reviewing code.",
      "",
    ].join("\n"),
    "utf8",
  );

  await fs.mkdir(path.join(skillsDir, "bad-name"), { recursive: true });
  await fs.writeFile(
    path.join(skillsDir, "bad-name", "SKILL.md"),
    [
      "---",
      "name: bad--name",
      "description: Invalid because of consecutive hyphens in the name.",
      "---",
      "",
    ].join("\n"),
    "utf8",
  );

  await fs.mkdir(path.join(skillsDir, "wrong-dir"), { recursive: true });
  await fs.writeFile(
    path.join(skillsDir, "wrong-dir", "SKILL.md"),
    [
      "---",
      "name: different-name",
      "description: Invalid because name does not match directory.",
      "---",
      "",
    ].join("\n"),
    "utf8",
  );

  const skills = await loadSkillIndex(workspaceDir, {
    builtinSkillsPath: path.join(tempRoot, "missing-builtins"),
  });

  assert.equal(skills.length, 1);
  assert.deepEqual(skills[0], {
    name: "code-review",
    description: "Reviews code changes for bugs and regressions when users ask for review help.",
    skillFilePath: path.join(workspaceDir, "skills", "code-review", "SKILL.md"),
  });
});

test("appendSkillCatalogInstructions keeps base instructions when no skills exist", () => {
  const baseInstructions = "You are a concise assistant.";
  const result = appendSkillCatalogInstructions(baseInstructions, []);
  assert.equal(result, baseInstructions);
});

test("appendSkillCatalogInstructions appends a skills catalog block", () => {
  const result = appendSkillCatalogInstructions("Base", [
    {
      name: "pdf-processing",
      description: "Handles PDF extraction and form filling tasks.",
      skillFilePath: "/tmp/skills/pdf-processing/SKILL.md",
    },
  ]);

  assert.match(result, /Agent Skills are available in two directories:/);
  assert.match(result, /Built-in skills:/);
  assert.match(result, /Available skills:/);
  assert.match(result, /pdf-processing: Handles PDF extraction and form filling tasks\./);
  assert.match(result, /\/tmp\/skills\/pdf-processing\/SKILL\.md/);
});

test("loadSkillIndex merges built-in and workspace skills, with workspace overriding duplicates", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-builtins-"));
  const builtinSkillsPath = path.join(tempRoot, "builtins");
  const workspaceRoot = path.join(tempRoot, "workspace");

  await fs.mkdir(path.join(builtinSkillsPath, "how-to-create-skills"), { recursive: true });
  await fs.writeFile(
    path.join(builtinSkillsPath, "how-to-create-skills", "SKILL.md"),
    [
      "---",
      "name: how-to-create-skills",
      "description: Built-in guidance for creating repeatable skills.",
      "---",
      "",
    ].join("\n"),
    "utf8",
  );

  await fs.mkdir(path.join(builtinSkillsPath, "duplicate-skill"), { recursive: true });
  await fs.writeFile(
    path.join(builtinSkillsPath, "duplicate-skill", "SKILL.md"),
    [
      "---",
      "name: duplicate-skill",
      "description: Built-in duplicate description.",
      "---",
      "",
    ].join("\n"),
    "utf8",
  );

  await fs.mkdir(path.join(workspaceRoot, "skills", "duplicate-skill"), { recursive: true });
  await fs.writeFile(
    path.join(workspaceRoot, "skills", "duplicate-skill", "SKILL.md"),
    [
      "---",
      "name: duplicate-skill",
      "description: Workspace override description.",
      "---",
      "",
    ].join("\n"),
    "utf8",
  );

  const skills = await loadSkillIndex(workspaceRoot, { builtinSkillsPath });

  assert.equal(skills.length, 2);
  assert.deepEqual(skills, [
    {
      name: "duplicate-skill",
      description: "Workspace override description.",
      skillFilePath: path.join(workspaceRoot, "skills", "duplicate-skill", "SKILL.md"),
    },
    {
      name: "how-to-create-skills",
      description: "Built-in guidance for creating repeatable skills.",
      skillFilePath: path.join(builtinSkillsPath, "how-to-create-skills", "SKILL.md"),
    },
  ]);
});

test("skill catalogs retain folded and literal YAML descriptions", async (t) => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-block-skills-"));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const dir = path.join(workspace, "skills", "report");
  await fs.mkdir(dir, { recursive: true });

  for (const [indicator, expected] of [
    [">- # one paragraph", "Review invoices and receipts."],
    ["|2-", "Review invoices\nand receipts."],
  ]) {
    await fs.writeFile(path.join(dir, "SKILL.md"), [
      "---", "name: report", `description: ${indicator}`, "  Review invoices", "  and receipts.",
      "license: MIT", "---", "# Report",
    ].join("\r\n"));
    const skills = await loadSkillIndex(workspace, { builtinSkillsPath: path.join(workspace, "empty") });
    assert.equal(skills.length, 1);
    assert.equal(skills[0].description, expected);
    assert.ok(appendSkillCatalogInstructions("Base", skills).includes(`- report: ${expected} (file:`));
  }
});

test("skill catalogs omit YAML comments while retaining quoted and embedded hashes", async (t) => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "heswe-comment-skills-"));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const dir = path.join(workspace, "skills", "report");
  await fs.mkdir(dir, { recursive: true });

  for (const [description, expected] of [
    ["Review C# code. # internal note", "Review C# code."],
    ['"Review issue #1." # internal note', "Review issue #1."],
    ["'Team''s #1 issue.' # internal note", "Team's #1 issue."],
    ["Use when: reviewing reports.", "Use when: reviewing reports."],
    ["Use when: reviewing reports. # internal note", "Use when: reviewing reports."],
    ["0123 # internal note", "0123"],
    ["false # internal note", "false"],
    ["null # internal note", "null"],
  ]) {
    await fs.writeFile(path.join(dir, "SKILL.md"), [
      "---", "name: report # internal note", `description: ${description}`, "---", "# Report",
    ].join("\n"));
    const skills = await loadSkillIndex(workspace, { builtinSkillsPath: path.join(workspace, "empty") });
    assert.equal(skills.length, 1);
    assert.equal(skills[0].description, expected);
  }
});
