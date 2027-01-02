# How workspaces work

A workspace is a directory with this general shape:

```text
workspace/
  config.json
  .env
  agents/
    default/
      config.json
      instructions/
        01-base.md
  assets/
  providers/
    openai/
      config.json
  skills/
  tools/
  channels/
    telegram/
      config.json
      123/
        state.json
        messages.jsonl
        files/
    slack/
      config.json
      C123456/
        state.json
        messages.jsonl
        files/
  users/
    <hashed-user-id>/
      channels/
        app/
          <thread-id>/
            state.json
            messages.jsonl
```

`config.json` contains the workspace name and format version. `.env` contains
provider and integration secrets. `agents/default/config.json` selects a
language provider and model; `auto` chooses the first configured provider with
an available key, or the built-in Mock provider when none is available. Mock
cycles through ten fixed replies independently in each thread. Its position
is stored with assistant messages, so it survives runtime restarts. It needs
no model API or key. Messages beginning with `tool: <name>` followed by JSON
object inputs call the named tool through the normal agent runtime and return
its result or error. Tool commands do not advance the fixed reply cycle.

`heswe create <path>` scaffolds the root config, provider config, `.env`, and
one Slack or Telegram channel. `heswe run <path>` starts every recognized
channel under `channels/`.

## Threads and persistence

Slack and Telegram threads live below their channel directory. Hosted app
threads live below a hashed user ID. The API checks the authenticated user
before returning a thread. Agents can access the whole workspace filesystem;
these directories do not isolate users from agent shell commands.

`messages.jsonl` is an append-only event log. Heswe AI never rewrites existing log
bytes. Old `messages.json` arrays are migrated on the first read or append. `state.json`
contains mutable metadata and is replaced atomically.

## Agent extensions

Save custom instructions as UTF-8 text under `agents/default/instructions/`.
The agent skips files that are blank, contain null bytes or have invalid
UTF-8. If any instructions remain, they replace the built-in base instructions.
The agent always appends channel and runtime information.

Workspace [skills](../skills.md) live under `skills/`. Workspace
[tools](../tools.md) live under `tools/`. Shared artifacts belong under
`assets/`; files specific to a conversation belong in that thread's `files/`
directory.

Agent subprocesses receive these environment paths:

- `WORKSPACE_PATH`: the workspace root.
- `THREAD_PATH`: the current thread directory.
- `SOURCE_PATH`: `SOURCE_PATH` or `REPO_ROOT` from the environment, otherwise
  the nearest Git root above the workspace.

Heswe AI builds this environment per thread. It does not write runtime paths or
workspace `.env` values into the server's global process environment, so
concurrent workspaces cannot overwrite each other's command context.

## Runtime lifecycle

`Workspace.run()` loads configuration and starts channel runtimes.
`Workspace.stop()` stops accepting provider events, waits for current thread
work to finish, closes agent sessions, and stops provider clients.

The current workspace requires a filesystem with append and atomic rename.
Do not point `WORKSPACES_PATH` at a raw S3 mount without testing those operations.
The [storage proposal](proposals/workspace-agent-sandboxing.md) covers scoped
S3 files and remote workspace computers.
