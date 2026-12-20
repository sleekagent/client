# Account safety and data collection

Reviewed 20 December 2026 for Sleek launches, local privacy and savings hooks, gateway routing and the account setup guide.

**Use local checks without a relay when the goal is privacy.** Use a supported, unmodified client with the account holder’s own sign-in. Sleek has no access to a provider’s enforcement decisions. No launch flag, redaction scheme, proxy or fixed address can guarantee uninterrupted access.

## What can still leave the computer

| Recipient or storage | Examples | What to review |
| --- | --- | --- |
| Model service | Prompt, conversation history, automatic instructions, project paths, Git context, code, tool descriptions, arguments, results, errors, attachments and screenshots | Start in a clean project you can share. Check imports, global instructions, indexing and tool permissions. A launch check covers only [selected files](PRIVACY.md). |
| Provider account and service | Sign-in, account and organization identifiers, subscription or API project, usage, payment, verification, timestamps, security records and support interactions | Keep native authentication, billing, verification and security flows intact. Use the provider's separate controls for training, history and retention. |
| Provider or connection operator | Connecting address, approximate location, network and connection information, user agent, application and OS version, device identifiers, language or time zone where collected | [Anthropic](https://www.anthropic.com/legal/privacy), [OpenAI](https://openai.com/policies/privacy-policy/) and [Google](https://policies.google.com/privacy?hl=en) describe collection across their services. A general disclosure does not prove that a specific CLI sends a field in every request. |
| Optional product analytics and crash services | Feature use, performance, counts, failures and stack traces | Use the [client-specific controls](PRIVACY.md#cli-coverage). Crash reporting, user feedback and product metrics can have different switches. |
| Customer or organization diagnostics | Session details, user and organization identifiers, email, plugin names, tool data and, if enabled, prompts, responses or full API bodies | [Claude Code monitoring](https://code.claude.com/docs/en/monitoring-usage), [Codex exporters](https://learn.chatgpt.com/docs/config-file/config-advanced) and [Copilot tracing](https://docs.github.com/en/copilot/reference/enterprise-administrators/opentelemetry-reference) are separate from product analytics. Follow administrator policy. Review the effective settings in the actual client. |
| Local storage and third parties | Shell history, resumable transcripts, logs, caches, clipboard history, editor indexes, other hooks, MCP servers, extension services, cloud jobs and backup copies | A local hook may run after a tool has acted. Other components can receive originals. Check each process, remote host and workspace independently. |

Sleek leaves system time, time zone, identity fields, credentials, provider endpoints and TLS validation in place. A labeled time zone pasted into text can be masked like other personal data. A client can still derive the local time and include working-directory context. The destination can associate requests with the authenticated account.

## Provider checks before use

| Provider | Check before enabling an integration |
| --- | --- |
| Claude Code | Keep the published binary and native sign-in options. Each user must authenticate directly. Never collect, transfer or intermediate subscription tokens. For a product running Claude Code, review [Anthropic's commercial and authentication conditions](https://code.claude.com/docs/en/legal-and-compliance) before release. Check [supported regions](https://www.anthropic.com/legal/supported-regions) for physical location, entity and ownership restrictions. |
| OpenAI and Codex | Verify the [supported location](https://help.openai.com/en/articles/7947663-chatgpt-and-openai-api-supported-countries-and-territories), plan and project. Personal credentials are individual. Respect [usage limits and protective measures](https://openai.com/policies/terms-of-use/). |
| Gemini CLI and Antigravity | Check the [Gemini CLI consumer transition](https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals) and [current authentication choices](https://geminicli.com/docs/get-started/authentication/). Never reuse [Gemini CLI OAuth](https://geminicli.com/docs/resources/tos-privacy/) in third-party agents. Keep [Antigravity entitlements](https://antigravity.google/docs/faq/) in the official runtime. Do not use it as another app’s model backend. |
| Copilot, Cursor, other agents and extensions | Verify the assigned seat and authorization for the **actual model service**. Check [Copilot limits](https://docs.github.com/en/enterprise-cloud%40latest/copilot/concepts/billing-and-usage/individuals/usage-limits) and [Cursor data processing](https://trust.cursor.com/faq). For OpenCode, Aider, Goose, Qwen, Hermes, OpenClaw, Cline, Kilo and editor extensions, review the selected backend, plugins and their authentication methods separately. A launcher entry establishes no provider approval. |

## Where an accidental problem could occur

1. **Routing changes.** A VPN, shared or changing exit, gateway failover, country exception, external login browser or app that ignores proxy settings can change the visible network path. API-only routing normally leaves login and chat on the default route. [Anthropic documents HTTP proxies](https://code.claude.com/docs/en/network-config). That support does not change location, organizational or account eligibility. Keep rotating-exit simulations out of live account testing. A gateway location cannot establish eligibility.
2. **Unexpected destinations.** The relay launch check finds a loopback listener. It cannot authenticate that listener. The launcher sets HTTP and HTTPS proxy variables for the child, retains existing exceptions and can supersede a workplace proxy. Check the authorized route first. Existing base URLs, credentials, certificates, proxy exclusions and extensions remain the user's responsibility. Sleek does not install a root certificate or decrypt the provider's TLS connection. Never submit model traffic to an untrusted endpoint.
3. **Background traffic.** Automatic fallback checks can run while idle. Use a dedicated operator-owned HTTPS endpoint returning 204 with no redirects, sensitive paths or credentials. Sleek rejects known provider domains as health targets. This catches common mistakes and cannot verify ownership, aliases, third-party clients or every provider. A gateway check proves nothing about the user's subscription.
4. **Retries and automation.** Sleek starts an agent once and returns its exit status. The agent or an external job can still retry. A blocked Gemini or Qwen prompt can return status zero. A savings hook can turn a result into feedback or interrupt further processing. Confirm actual results before rerunning tools, especially writes or purchases. Leave optional savings off until tested with the intended client version.
5. **Managed devices.** Obtain approval for diagnostic changes and networking. Check effective OpenTelemetry, history, retention and device policies. Already-running servers, separate IDE processes, hosted agents and remote machines do not inherit a new CLI process's flags.

If verification or a warning appears, pause automation. Use the official app to check the sign-in, secure the account, review unfamiliar sessions and follow the provider's instructions. [OpenAI's alert guidance](https://help.openai.com/en/articles/10471992-why-am-i-receiving-a-suspicious-activity-alert) includes temporarily disabling VPNs and proxies. [Anthropic verification](https://support.claude.com/en/articles/14328960-identity-verification-on-claude) can be routine. Use its [appeal process](https://support.claude.com/en/articles/8241253-safeguards-warnings-and-appeals) if access is suspended. Do not keep retrying, switch identities or send credentials or verification documents to Sleek.

[VPN experiences on Reddit](https://www.reddit.com/r/ClaudeAI/comments/1pmmtkj/does_claude_actually_ban_accounts_for_using/) vary. One [suspension report](https://www.reddit.com/r/ClaudeCode/comments/1xa0cs2/account_suspended/) was updated to identify a company account. These reports cannot establish a cause, safe threshold or probability of account action.

## Sleek's own data flows

- **Local checks and masking** run independently of networking, billing and account linking. The desktop draft and Claude restoration maps live in memory. Model input, local copies or restored text can outlive them.
- **Optional linked Token Saver** fetches the installation's switch at session start using a Sleek credential. Account storage includes the client type, installation and account references, credential digest and preference state. This sync sends no prompt, matches, tool text or provider token. Local savings totals are separate.
- **Account and gateway services** still need operational data. The service can receive connecting IP and country, rate-limit requests, keep account, device, subscription and usage records, and revoke access. Gateway health reports include aggregate connection and byte counts and availability. Infrastructure operators can see network metadata. A VPN adds another operator to trust.
- **Network features** can contact a gateway health service, a signed feed host and, when requested, a country lookup or country list host. See [routing and exceptions](ROUTING.md). CLI telemetry controls do not disable these features.

## Reproducible evidence

Run `npm test` from the client repository. The tests cover every launcher, ordinary and privacy launches, relay combinations, unchanged authentication and trust settings, Gemini setup, one-shot process failure, privacy and savings independence and invalid health targets.

On macOS with trusted native executables, run `node check-telemetry.mjs /absolute/path/to/claude /absolute/path/to/codex`. The [isolated check](check-telemetry.mjs) uses synthetic keys, temporary homes, an outbound network sandbox and a local model and collector. It deliberately enables custom reporting in the fixture to verify that the control can receive events. The [six-client review](CLIENT-PRIVACY-REVIEW.md) covers desktop scope, local transcripts and the Antigravity hook.

| Native client | Ordinary Sleek launch with collector configured | Privacy launch | Model result |
| --- | --- | --- | --- |
| Claude Code 2.1.345 | Logs and metrics received | No collector requests under `--privacy` or `--redact` | One successful model request in each run. The project directory marker, tool definitions and a metadata object remained visible. |
| Codex CLI 0.179.0 | Logs, traces and metrics received | No collector requests under `--privacy` | One successful model request in each run. The project directory marker remained visible. |
| Codex desktop's bundled CLI 0.154.0-alpha.6.2 | Logs and traces received. Metrics arrived only in the separate analytics-enabled control | No collector requests under `--privacy` | The executable completed one local model call in each mode. The desktop UI was not launched. |

Each model run also made one bodyless connection request to the fixture. Counts are local observations with these versions and synthetic API configurations. This experiment does not measure all attempted external connections, user subscription sessions, provider-side processing, native desktops, or the likelihood of an account alert. No real provider account was exercised.
