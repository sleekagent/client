# Privacy checks for AI agents

Reviewed 20 December 2026. The most important thing to inspect is **what gets assembled around the prompt**. During a local Claude Code test, the model endpoint received an email from project instructions even when the submitted prompt was clean and tool results were masked. This is why launch checks include selected instruction files.

Read the [six-client review](CLIENT-PRIVACY-REVIEW.md) for desktop scope, version differences and transcript tests. See [account safety and data collection](ACCOUNT-SAFETY.md) for provider rules, routing risks and the local collector tests.

## Telemetry controls

Every `sleek launch` requests supported client opt-outs, including when using a relay. **Use `--privacy` for additional controls on custom diagnostic exports** and the preflight check. Claude's `--redact` includes its private diagnostic settings but only `--privacy` checks arguments and instruction files. These options do not require Token Saver or a VPN. A native app opened separately uses its own settings.

### Save or inspect a local opt-out

Use `telemetry-status` to inspect the saved user preferences. To change them, use `telemetry-off` for the desired client where permitted, then restart all clients sharing that profile. Close other settings editors first. No provider login is required.

```sh
sleek privacy telemetry-status claude
sleek privacy telemetry-off claude
sleek privacy telemetry-status codex
sleek privacy telemetry-off codex
sleek privacy telemetry-status gemini
sleek privacy telemetry-off gemini
```

| Local user profile | What changes |
| --- | --- |
| Claude Code, including local Code sessions using the same profile | In `~/.claude/settings.json` or the selected `CLAUDE_CONFIG_DIR`, sets `env.DISABLE_TELEMETRY` and `env.DISABLE_ERROR_REPORTING` to `"1"` and requests the [diagnostic capture opt-outs](privacy-profiles.mjs). Remote Control may become unavailable. Review inherited variables and desktop diagnostics separately. |
| Codex, including local app sessions using the same profile | In `~/.codex/config.toml` or the selected `CODEX_HOME`, turns off analytics, prompt and response logging, automatic approval review logging and successful streaming deltas. Sets `otel.tool_result.max_bytes` to zero and the three exporters to `"none"`. Preserves comments, other profiles, history and feedback settings. If a custom exporter table or incompatible layout prevents a safe update, the file is left alone. Review it manually or use `sleek launch --privacy codex` for one process. |
| Gemini CLI | Sets `privacy.usageStatisticsEnabled`, `telemetry.enabled` and `telemetry.logPrompts` to false in the user settings, using `GEMINI_CLI_HOME` when specified. |
| Antigravity Desktop and CLI | Turn off **Enable Telemetry** under **Settings → Account**. The choice is saved with the Google account. `sleek privacy telemetry-status agy` explains the manual check. Sleek cannot verify or change this preference. |

Saved preferences survive hook removal. To revert, restore the previous values in the client's settings. The commands never change project configuration, system policy, account data controls or other users’ profiles. A saved value cannot confirm which profile a running app loaded.

Check effective settings after upgrades. Configured collectors may still receive diagnostics on ordinary launches. Private launches of Claude Code, Copilot, Goose, Kilo, OpenClaw and OpenCode omit inherited standard OTLP endpoints and headers and set `OTEL_SDK_DISABLED=true` for the child. Copilot's file destination is removed too. Descendants can inherit the changes. Managed policy, other integrations and previously running daemons need separate checks. Use these options only where authorized. No switch here disables provider security, billing, account verification, update checks or server-side records.

## Choose the right check

| When | What to use | What happens |
| --- | --- | --- |
| Sharing text with any app | Desktop → **Mask personal details** | Mask a draft, review it, copy the masked version and paste the reply back to restore exact placeholders. No agent integration required. |
| Reviewing a document | `sleek privacy check --stdin < draft.txt` | Report detected categories only. The input must be UTF-8 text up to 1 MiB. A match or unreadable input returns a nonzero exit status. |
| Opening a project | `sleek privacy check codex` | Check the current folder without starting Codex. Replace `codex` with any ID below. Run `sleek privacy codex` for the exact path list and controls. |
| Starting a CLI | `sleek launch --privacy codex` | Also check launch arguments, stop before starting the client on a match or incomplete check, and apply documented settings for that invocation where available. |
| Checking subsequent prompts | `sleek privacy install codex` | Add a local user hook. Available for Codex, Gemini, Qwen and Antigravity. Restart, review and test it. |
| Checking Claude Code prompts and results | `sleek launch --privacy --redact claude` | Add session hooks for prompts, supported tool results, terminal replies and same-file edits. See [restoration rules](README.md#personal-data-checks-for-claude-code). |

The checks and masking are optional. No Sleek sign-in, savings installation or relay is required. Sleek sends no privacy matches, prompts or restoration maps to the account service. A pre-existing linked savings hook still syncs its own switch. Enabling or disabling that switch does not enable or disable privacy checks.

**Restoration is local.** The Desktop mapping belongs to one draft. Editing the original, clearing it, closing the window or 10 minutes of inactivity discards the mapping. Keep the original until you have checked the result. Unrecognized or changed tokens can remain in replies. A restored reply may contain a sensitive link or command. Desktop displays it as plain text and never runs it or automatically copies it. The system clipboard, its history and other apps are separate.

**Pattern coverage.** Checks look for common email addresses, macOS, Linux and Windows home prefixes, IPv4 addresses, and labeled user names, host names and time zones such as `TZ=Europe/Madrid`. A home path can still expose a project name. Likely credentials include selected key prefixes, private-key headers, authorization headers, password or token assignments and URLs with embedded credentials. Remove these before submitting. Claude Code withholds a matching tool-result text field without storing a reversible credential. These heuristics can mistake version numbers or examples for personal data and miss names, phone numbers, IPv6, unusual formats, unlabeled locations, split secrets or encoded data. Review the masked version.

**Scope of launch checks.** Use the project folder the agent will actually open. Sleek reads only named paths there and, for listed rule folders, Markdown, MDC and text files up to four levels below the folder. It limits work to 160 entries, 256 KiB per file and 2 MiB total. It pauses on links in inspected paths, unsupported encodings, size limits and read errors. It reports a fixed source label and category. It does not rewrite files or print the matched value. Shell arguments may already be visible in local process lists or history. Never pass secrets as arguments.

This check does not follow instruction imports, discover parent or global instructions, inspect other working directories selected by flags, inspect the agent’s stdin, read environment files, or watch what changes after launch. Run the separate stdin check before piping text. Treat an empty result as limited coverage.

## CLI coverage

The launch check above is available for **every row**. The middle column lists launch defaults, additional privacy settings and optional hooks. Settings request a behavior from the installed client. Version, managed policy and other configuration can affect it.

| App and ID | Additional controls in Sleek | Check separately |
| --- | --- | --- |
| Claude Code · `claude` | Opts out of product metrics and error reporting. With `--privacy` or `--redact`, disables feedback and [OpenTelemetry content and exports](https://code.claude.com/docs/en/monitoring-usage), skips the initial Git snapshot and inline file expansion. Remote Control can be affected. | Review [memory, rules and imports](https://code.claude.com/docs/en/memory), [hooks](https://code.claude.com/docs/en/hooks), [data usage](https://code.claude.com/docs/en/data-usage), tool inputs, failed tools and working folder. |
| Codex CLI · `codex` | Sets `analytics.enabled=false`. With `--privacy`, sets the three log, trace and metrics exporters to `"none"`, limits logged content, disables feedback and sets `history.persistence="none"`. Optional prompt hook. | Check [exporters and history](https://learn.chatgpt.com/docs/config-file/config-advanced), memory and resumable sessions. For one-shot tasks consider [exec --ephemeral](https://learn.chatgpt.com/docs/non-interactive-mode). [PreModelRequest is diagnostic](https://learn.chatgpt.com/docs/hooks). Concurrent hooks may still receive the original prompt. |
| Gemini CLI · `gemini` | Requests no [telemetry or prompt logging](https://geminicli.com/docs/cli/telemetry/). Use `sleek privacy telemetry-off gemini` for the separate persistent opt-out. Optional prompt hook. | [Usage statistics](https://geminicli.com/docs/reference/configuration/) have their own switch, `privacy.usageStatisticsEnabled`. Inspect [GEMINI.md imports](https://geminicli.com/docs/cli/gemini-md/), memory, extensions and temporary tool output. |
| OpenCode · `opencode` | With `--privacy`, removes inherited [trace and log destinations](https://opencode.ai/docs/troubleshooting/). | Check global and ancestor [instructions](https://opencode.ai/docs/instructions/), [server plugins](https://opencode.ai/docs/build/plugins/server/), sharing and [trace destinations](https://opencode.ai/docs/troubleshooting/). Recheck plugin APIs on upgrades. |
| GitHub Copilot CLI · `copilot` | Passes [--disable-client-telemetry](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/configure-copilot-cli). | With `--privacy`, Sleek also disables [CLI trace and content options](https://docs.github.com/en/copilot/reference/enterprise-administrators/opentelemetry-reference). Server-side activity is separate. Review trusted directories, allowed URLs and [hook semantics](https://docs.github.com/en/copilot/reference/hooks-reference). A transformed-prompt rewrite cannot block a turn. |
| Cursor Agent CLI · `cursor-agent` | Launch check only. | Verify [Privacy Mode](https://cursor.com/security), shell and MCP permissions and actual [ignore behavior for your interface](https://cursor.com/docs/context/ignore-files). Check terminal and editor paths independently. |
| Aider · `aider` | Uses [--no-analytics](https://aider.chat/docs/config/options.html) for this invocation. | Check the [repository map](https://aider.chat/docs/repomap.html), selected files, [explicit conventions](https://aider.chat/docs/usage/conventions.html), input and chat history, and Git identity. |
| Goose · `goose` | Sets `GOOSE_TELEMETRY_ENABLED=false`. With `--privacy`, disables OpenTelemetry export and GenAI message content capture. | Review extensions, local sessions and custom exporters. The [environment reference](https://github.com/aaif-goose/goose/blob/main/documentation/docs/guides/environment-variables.md) documents usage data and OpenTelemetry separately. |
| Qwen Code · `qwen` | Disables [usage statistics, telemetry, prompt logging and sensitive span attributes](https://qwenlm.github.io/qwen-code-docs/en/users/configuration/settings/). Optional prompt hook checks both prompt fields when present. | Review [command expansions, delegated sessions and pasted text](https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/), debug logs and model provider settings. |
| Antigravity CLI · `agy` | Optional check of the latest user input on `PreInvocation`. | Turn off **Enable Telemetry** in [account settings](https://antigravity.google/docs/settings/?tab=cli). Review browser access and permission presets. The [global hook file](https://antigravity.google/docs/hooks/?tab=cli) can affect the app and IDE too. |
| Hermes · `hermes` | Launch check only. | Review profile memory, gateway recipients, cron and media. [privacy.redact_pii](https://hermesagent.com/docs/user-guide/configuration) covers select gateway IDs on WhatsApp, Signal and Telegram. Names and other channels need their own review. |
| OpenClaw · `openclaw` | Sets [`DO_NOT_TRACK=1` and `CLAWHUB_DISABLE_TELEMETRY=1`](https://docs.openclaw.ai/gateway/telemetry) for feature counts and ClawHub reporting. With `--privacy`, requests [no OpenTelemetry exports](https://docs.openclaw.ai/gateway/opentelemetry/setup). | Update checks continue. Check the running gateway. Review [workspace identity and memory](https://docs.openclaw.ai/concepts/agent-workspace), recipient access and [raw logs, sessions and archives](https://docs.openclaw.ai/gateway/security/secrets-and-storage). Diagnostic masking does not remove original text from transcripts. |
| Cline CLI · `cline` | Sets [CLINE_TELEMETRY_DISABLED=1](https://github.com/cline/cline/blob/main/docs/enterprise-solutions/monitoring/telemetry.mdx). | Check [task context and .clineignore](https://docs.cline.bot/core-workflows/task-management), the chosen provider and [auto-approval](https://docs.cline.bot/features/auto-approve). |
| Kilo Code CLI · `kilo` | Sets [KILO_TELEMETRY_LEVEL=off](https://kilo.ai/docs/code-with-ai/platforms/cli). With `--privacy`, removes inherited OTLP destinations. | Check [crash reporting and product settings](https://kilo.ai/docs/getting-started/settings/product-telemetry), separate OTLP exports, session sharing and indexing. |

### Install and verify an optional prompt check

Use one ID per command. Setup writes to your user profile only when requested. Keep the Node executable and Sleek installation in place. Uninstall before moving them. Settings must be regular, owned JSON files. Existing unrelated keys and other hooks are preserved.

| ID | User settings | Event | Result on a match |
| --- | --- | --- | --- |
| `codex` | `$CODEX_HOME/hooks.json` or `~/.codex/hooks.json` | [UserPromptSubmit](https://learn.chatgpt.com/docs/hooks) | Block and show a generic reason. Review the exact command in `/hooks` first. |
| `gemini` | `~/.gemini/settings.json` | [BeforeAgent](https://geminicli.com/docs/hooks/reference/) | Deny the turn. |
| `qwen` | `~/.qwen/settings.json` | [UserPromptSubmit](https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/) | Block the submitted prompt. |
| `agy` | `~/.gemini/config/hooks.json` | [PreInvocation](https://antigravity.google/docs/hooks/?tab=cli) | Request termination with a local error message. |

1. Run `sleek privacy install gemini`, replacing `gemini` with the desired ID. Restart the client. Review hook approvals and any policy restrictions.
2. Run `sleek privacy status gemini`. A configured entry only confirms that the expected definition is present.
3. In an empty test project, submit `demo@example.invalid` **inside the client**. Verify a Sleek rejection, then try an innocuous prompt. A launch-time rejection alone does not exercise the installed hook. Test each UI and automation mode separately.
4. Run `sleek privacy uninstall gemini` and restart to remove this check. If a command was edited manually, inspect the entry before removing it. Sleek declines to overwrite a changed entry.

These hooks can pause supported prompt text. They cannot recall history, filter every tool or attachment, or guarantee a client will honor a timeout or failure. They do not restore arbitrary tool arguments. For reversible replies use the Desktop draft. Never grant additional tool permissions to make a privacy hook work.

## Desktop and editor review

Use the local draft tool for all of these. A CLI launch option does not change a separately running graphical app.

| Client | Review before sharing a workspace |
| --- | --- |
| Claude Desktop | [Local Code sessions](https://code.claude.com/docs/en/desktop) can share settings and hooks with the CLI and load additional desktop MCP servers. Sleek's `--redact` attaches only to one CLI launch. Review Chat, Cowork, remote sessions, [local extensions](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop), permissions and reporting separately. |
| Codex app | Verify the active local profile, [shared hooks and approvals](https://learn.chatgpt.com/docs/hooks), history, memory and Data Controls. Cloud orchestration does not run local command hooks. |
| Antigravity Desktop | [Turn off telemetry](https://antigravity.google/docs/settings/) in account settings. Review [shared hooks](https://antigravity.google/docs/hooks/), browser access, permissions and transcripts. Mask before pasting. A rejected prompt appeared in local storage in the CLI test. |
| Cursor editor | Verify [Privacy Mode](https://cursor.com/security), indexing, project rules and [ignore boundaries](https://cursor.com/docs/context/ignore-files). A terminal or MCP tool can have different file access. |
| VS Code with Copilot, Cline or Continue | Set [`telemetry.telemetryLevel` to `off`](https://code.visualstudio.com/docs/configure/telemetry). Inspect [content and identity capture](https://code.visualstudio.com/docs/agents/guides/monitoring-agents), [VS Code hooks](https://code.visualstudio.com/docs/agent-customization/hooks), Cline task context, and [Continue telemetry and provider configuration](https://docs.continue.dev/guides/running-continue-without-internet). Review each extension separately. |
| Windsurf | Review [Cascade exclusions](https://docs.devin.ai/windsurf/plugins/cascade/cascade-overview), workspace rules, memories, terminal and browser access. |
| ChatGPT Desktop | Check [Work with Apps on macOS](https://help.openai.com/en/articles/10119604-work-with-apps-on-macos), Accessibility access, connected apps, memory and [Data Controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt). |

## What to audit in any new agent

1. **Inputs.** Trace typed text, pasted logs, stdin, dropped attachments, screenshots, embedded document metadata, selected text, terminal scrollback and browser tabs. Check slash commands after expansion too.
2. **Automatic context.** Inspect working paths, host names, time labels, language, Git authors and remotes, project instructions and their imports, indexes, embeddings, session summaries and memories. Inspect both global and workspace settings.
3. **Tools and destinations.** Check the permissions and recipients for shell commands, file reads, MCP, web search, external plugins, delegated agents, browser tools, cloud runners, notification channels and scheduled tasks. Test errors and retries. Other hooks can receive original inputs.
4. **Persistence.** Check terminal history, local logs, SQLite sessions, prompt caches, trace collectors, backups, support bundles and account history. Verify retention, deletion, training preferences and feedback policies for the selected provider and plan.
5. **Account and network.** Credentials can associate a request with an account. The [Anthropic](https://www.anthropic.com/legal/privacy) and [OpenAI](https://openai.com/policies/privacy-policy/) policies describe time zone and device information. [Google](https://policies.google.com/privacy?hl=en) describes identifiers and connection data. These are general disclosures. They do not establish which fields a particular CLI sends on every request or what triggers account enforcement. Sleek leaves credentials, system clock, time zone and provider identity fields intact. A proxy can route encrypted traffic without reading the prompt, and an app can ignore proxy settings.

**Community reports are test leads.** A [Cursor discussion about environment files](https://www.reddit.com/r/cursor/comments/1spknaj/cursor_autocomplete_revealing_secrets_for_env/) and a [Codex session indexing example](https://www.reddit.com/r/codex/comments/1vb0law/i_built_a_local_search_layer_for_codex_session/) suggest two separate checks. Test an ignored synthetic file via indexing, attachments and the terminal, then check what remains searchable locally after the session. Neither report proves a provider's account-detection rules.

## Validation and limits

Run `npm test` for the client contracts. With Playwright Chromium installed, run `node desktop/check-privacy.mjs` for the offline renderer. Automated tests use synthetic values, disposable profiles and no provider accounts. They check launch profiles, incomplete reads, non-disclosure in diagnostics, unrelated settings, independent savings toggles, native event contracts and mapping isolation. In a network-restricted macOS fixture, Claude Code 2.1.345 completed a local mock Read, same-file Write, Bash and display round trip with savings enabled. Gemini CLI 0.73.0 and Qwen Code 0.30.6 both produced a Sleek rejection for a synthetic address in headless mode. Client exit status alone was insufficient to identify the rejection.

Claude Code 2.1.345 and Codex CLI 0.179.0 each completed a synthetic [local model and collector test](ACCOUNT-SAFETY.md#reproducible-evidence). Aider 0.86.2 accepted the launch flags for a version check. Codex and Antigravity prompt decisions were tested with synthetic hook events. Antigravity CLI 1.6.1 also ran the installed hook during an isolated print request. The Sleek desktop renderer was tested headlessly with mock IPC, including draft isolation and expiry. These tests do not validate every native binary, real provider retention, traffic coverage, managed deployments or signed-in desktop behavior.
