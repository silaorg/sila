# Heswe AI

Read the [README](README.md). If AIRul is missing, run
`git submodule update --init vendor/airul` from the repository root.
Use the relevant [AIRul rules](vendor/airul/README.md#rules) and
[requested actions](vendor/airul/README.md#actions).

List [local rules](docs/dev/rules) and read the relevant ones before working.
They take precedence over shared guidance.

## Project conventions

- Keep `packages/heswe` in JavaScript. Node runs it directly. Use TypeScript in packages that already build it, including `packages/client` and `packages/web`. Use lowercase, dash-separated names for new JS and TS files.
- Check workspace, channel and agent runtime boundaries when tracing a request. Run focused package tests before workspace checks.
- Follow the [commit format](docs/dev/rules/how-to-commit.md) before committing or pushing. When asked to push, use the current branch without changing the remote.
- For [documentation](vendor/airul/rules/how-to-write-docs.md), use shallow headings and avoid em dashes.
- Keep active [proposals](vendor/airul/rules/how-to-write-proposals.md) in `docs/dev/proposals` without time estimates. Remove implemented or rejected proposals and move lasting explanations into `docs/dev/how-*.md`.
- If referencing or porting behavior from the earlier AI implementation, read [how to reference the earlier implementation](docs/dev/rules/how-to-reference-earlier-implementation.md).
- For frontend work in `packages/web` or `packages/client`, also check [the app rules](docs/dev/rules/how-to-work-with-app).
- Before adding workspace-local extensions, check [how to create tools](packages/heswe/builtin-skills/how-to-create-tools/SKILL.md) and [how to create skills](packages/heswe/builtin-skills/how-to-create-skills/SKILL.md).

Adjust this doc if you spot any broken links or other rules worth adding here.
