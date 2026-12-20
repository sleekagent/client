# Sleek Agent

Desktop and command-line clients for local AI tools. The client builds a scoped profile and runs the separately installed [Mihomo engine](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.35). The default is [AmneziaWG](https://docs.amnezia.org/documentation/amnezia-wg/). VLESS over TCP with verified TLS is an optional Xray-compatible path.

Read [Split routing](ROUTING.md) for app selection, country suggestions and mobile profiles. Check [account safety and data collection](ACCOUNT-SAFETY.md) before connecting an agent.

## Desktop beta

Use Node 24. Install Mihomo 1.19.35 separately at ~/.config/sleekagent/bin/mihomo (mihomo.exe on Windows). From this folder run `npm ci` then `npm run desktop`. Run `npm run bundle` to produce a local application for your current platform. Mac arm64 has been exercised. Windows and Linux builds need platform testing. Keep the GUI unprivileged.

Import your gateway and optionally a website route selection. The app holds gateway data in the main process. Scanning a QR code transfers a public rule URL only. Install a compatible client and your own gateway separately on the destination. [Mobile and router setup](https://github.com/sleekagent/configs).

Automatic mode asks the operating system for a TUN device and route changes. No local HTTP or SOCKS port is configured. This mode requires an appropriately authorized core and is experimental. It uses hostname metadata to select API connections. Encrypted hostnames or direct IP use can prevent matches. If TUN access is unavailable, choose manual relay mode. Never run the GUI as root.

### Smart Token Savings

Open **AI savings** in Sleek Agent Desktop. Choose **Turn on** beside an installed app, restart that app and review any approvals. In Codex, review both Sleek commands in `/hooks`. Pause an app with its switch or choose **Remove** before moving the desktop app. No account, VPN connection or separate Node installation is required for packaged desktop setup.

Claude Code and Codex CLI can shorten repeated command output. The dashboard estimates the difference on shortened results with the bundled o200k_base tokenizer. It saves only cumulative counts per app in `~/.config/sleekagent/hooks/totals.sqlite`. Clear them in **About your savings**. Actual provider counts and costs vary.

For Gemini CLI, Desktop uses the [native output limit](https://geminicli.com/docs/reference/configuration/) of 12,000 characters. Gemini may store full results in its temporary folder. Its savings are excluded from totals. Restart Gemini after each change. Removal preserves later edits to the limit. Existing CLI integrations keep their own settings.

Use **Check notes or work updates** to preview and copy shorter notes or logs yourself. This preview is excluded from the totals. Run `npm run test:desktop` to exercise the UI in temporary profiles.

## Optional manual relay

Select Manual HTTP / SOCKS relay in the GUI or use `node sleek.mjs start example.json --relay`. This switches TUN off and starts one loopback listener. Use one of these options in the agent environment. Do not set them system-wide.

```sh
HTTP_PROXY=http://127.0.0.1:17890 HTTPS_PROXY=http://127.0.0.1:17890 your-agent
ALL_PROXY=socks5h://127.0.0.1:17890 your-agent
```

HTTPS uses CONNECT. The relay does not decrypt TLS. Selected hosts use the configured upstream. Other destinations are direct. Local processes can use this port while active. Use a single-user machine. Stop the relay when finished.

## Try it

Use Node 24 and the Mihomo executable on PATH. The first two commands work without a gateway.

```sh
node --test
node sleek.mjs routes example.json
export SLEEK_GATEWAYS="$HOME/.config/sleekagent/gateways.json"
chmod 600 "$SLEEK_GATEWAYS"
node sleek.mjs check example.json
node sleek.mjs start example.json
```

## Two separate files

- **Route selection** · [example.json](example.json) accepts services anthropic and openai. Set protocol to amneziawg (default), vless, reality or auto. Incoming route files cannot select an arbitrary remote address, add hosts, enable TUN or supply credentials. Only the two API hostnames shown by the routes command are covered. Hosted chat and browser authentication may use different domains.
- **Private gateway data** · Get access from an authorized gateway operator. Use a separate private file. For JSON, use the following fields. It must contain an amneziawg object for the default mode or a vless object for VLESS. Never commit this file. An export of route choices from the preview site carries no tunnel access.

For amneziawg, copy the provider's [Mihomo WireGuard fields](https://wiki.metacubex.one/en/config/proxies/wg/) server, port, ip, private-key, public-key and amnezia-wg-option. Set the option's version to 2 or 3 according to the issued settings. Mihomo uses 3 for the version 3 family including supported 3.1 options. Optional fields are ipv6, pre-shared-key, mtu and persistent-keepalive. This is a JSON adapter for a single peer. Alternatively set SLEEK_GATEWAYS to a native AmneziaWG .conf file for a single full-range peer. The reader maps supported 2.x and 3.x fields and rejects extra hooks, unknown fields, multiple peers or restricted AllowedIPs. It keeps local DNS settings in place. The route selection still decides which API calls use the peer. Encrypted share links require an operator export.

For vless, supply server, port, uuid and optionally servername for the verified certificate. This build supports TCP with TLS. For legacy auto, provide both entries and an operator-approved healthURL returning 204 over HTTPS. The core checks the paths at 120-second intervals and prefers AmneziaWG. Auto can change the observed IP. Keep it off for dedicated addresses unless the operator has verified that both paths keep the same exit. Failed streaming requests need application-level recovery.

### Optional Xray transport

For desktop manual relay or CLI `--relay`, install [Xray-core](https://github.com/XTLS/Xray-core/releases/tag/v26.11.9) as `~/.config/sleekagent/bin/xray` (xray.exe on Windows). Keep Mihomo installed. Select `reality` with an operator-issued reality object containing server, port, uuid, servername, publicKey and shortId. This uses VLESS Vision over TCP. Only TCP requests sent to the relay are covered. Experimental system routing requires a public IPv4 Xray address. It excludes that one host from the TUN to avoid recapturing Xray itself. This exception applies to all traffic to that IP. Use a dedicated endpoint.

With `auto`, a reality entry takes priority over vless. Include amneziawg and an HTTPS healthURL that answers HEAD with 204 on both paths. The group prefers Xray and checks every 30 seconds. A failed check can switch new requests to AmneziaWG. Missing binaries or invalid profiles stop startup. Check both paths preserve your exit before enabling automatic selection.

### Managed installation

Install the operator pin through an authenticated channel separate from the profile download. Put it at `~/.config/sleekagent/operator.json` with owner-only permissions. The client then requires a signed device profile, checks gateway identities and engine digests and records the highest accepted revision. Set the same file permissions on the profile. Keep the revision file when updating. The operator must issue a higher revision for recovery. The client stops the engines when the lease expires or the pin changes. The signed file contains credentials. Signing provides no confidentiality.

Choose Automatic fallback with the managed file to use both transports. The desktop relay checks the enrolled HTTPS endpoint through the selected path. A successful check confirms that endpoint only. Automatic system routing still reports the gateway as unverified. Lease enforcement assumes a trusted clock, local filesystem and running supervisor. It does not provide server-side revocation of copied credentials.

### Mobile and router imports

These exports are for separately issued unmanaged devices. The managed desktop profile stays on the enrolled machine. Do not send these files to a public subscription converter.

- With a route selection using `reality`, run `sleek mobile choices.json /private/device.txt`. Import the resulting private VLESS URI in an Xray-compatible mobile client. Select the policy feed separately for split routing. This is a single TCP path. Issue a separate native AmneziaWG profile for manual backup.
- For a router with both engines, select `auto` with a dual gateway file and run `sleek router choices.json /private/new-directory --relay`. Start Xray with xray.json, then Mihomo with mihomo.yaml. Keep the authenticated internal port 17891 and the application relay 17890 on loopback. This does not modify OpenWrt or OPNsense firewall policy. Traffic from LAN devices needs a separate approved routing policy.

## Reliability boundaries

No direct choice exists inside the fallback group. Missing domains, unsupported clients, IP literals, DNS and a stopped local proxy can still change how a request leaves the device. Do not treat this as a kill switch. The default automatic mode asks Mihomo to change system routes and inspect host metadata. It requires OS privileges and has only been syntax checked. Choose --relay for per-agent operation. A private temporary directory holds a generated config while the process runs. An abrupt kill can leave it behind.

Checked with Mihomo 1.19.35 on macOS arm64. Synthetic tests checked configuration parsing and loopback routing, without a production gateway. Real connectivity, throughput and availability on any particular network remain unverified. No third-party client code or binaries are distributed here. Use only on networks and services you are authorized to access.

## Optional router relay

On a trusted workstation, set SLEEK_GATEWAYS as above. Run `node sleek.mjs router example.json /private/path/config.yaml --relay`. This creates a new file containing credentials. Protect it like the gateway file. Transfer it privately to a router with compatible Mihomo, restrict read permissions, validate with `mihomo -t -f /private/path/config.yaml`, then run the core with that file. The export has no automatic routing. Only processes on the router can reach this listener. For another machine use authenticated SSH local forwarding to router loopback if supported. Never open port 17890 on the WAN. Stop Mihomo and securely remove obsolete configs when finished. Native router policy routing is a separate option.

## Agent launcher and local log preview

Install the CLI with npm link in this directory or run node sleek.mjs in place of sleek. Start routing separately, then use a command from the desktop Launch an agent panel or run one of these in a terminal.

```sh
sleek clients
sleek launch claude
sleek launch --relay codex
sleek launch --relay gemini
sleek launch --relay opencode
```

Sleek requests [supported telemetry opt-outs](PRIVACY.md#telemetry-controls) by default for new CLI processes. Add `--privacy` before the app name to check project context and limit custom diagnostics where supported. Use `sleek privacy telemetry-status codex` to inspect saved preferences and `sleek privacy telemetry-off codex` to persist the opt-out. Substitute `claude` or `gemini` for their profiles. In Antigravity, turn off **Enable Telemetry** in account settings. A provider can still identify the account. Claude Code metrics opt-out may affect Remote Control.

This invokes an installed CLI by name on PATH without a shell. Sleek prepends supported preferences and rejects conflicting telemetry overrides. Use --relay only with your own manual relay already active. The port check confirms a listener, not its identity. Only the child and its descendants inherit the new proxy settings. Existing proxy exceptions still apply. Some apps ignore proxy variables. No authentication or API endpoint is changed. The default routing rules select only the two API hosts. For other providers, set the exact hosts in Advanced. Verify your own region, endpoints and app version. A client may use its own service, ignore proxy environment variables or reuse an existing process with different settings.

| Client | Setup |
| --- | --- |
| Claude Code, Codex CLI, Gemini CLI | Launch an installed CLI. Each has its own optional Token Saver adapter below. |
| OpenCode, Copilot CLI, Cursor Agent CLI, Aider, Goose, Qwen Code, Antigravity CLI, Hermes, OpenClaw, Cline CLI and Kilo Code CLI | Run `sleek clients` for the exact launch command. Sleek can pass proxy settings to the child. Use `sleek save` for manual log cleanup. |
| Cursor, VS Code with Copilot, Cline or Continue, Windsurf | Start the manual relay, select the editor in Sleek and use the proxy address in the editor’s HTTP proxy settings. Check extension traffic separately. |
| Claude Desktop, Codex app, ChatGPT Desktop, Antigravity Desktop | Check the approved route for each application. Local Code sessions and Codex can share CLI configuration. Antigravity shares its global hook file. Review [desktop settings and session limits](CLIENT-PRIVACY-REVIEW.md) before relying on a hook. |

For command-line cleanup, pipe diagnostic text into `sleek save`. The filter strips terminal colors and collapses adjacent duplicates, preserving common error lines. It reports bytes removed. It does not intercept agent traffic, estimate bills, persist originals or modify files. Keep your original output and review the result before sharing. The CLI expects bounded input and passes invalid UTF-8 and inputs over 4 MiB through unchanged.

### Optional Token Saver hooks

The launcher, relay and calculator work independently. To shorten repetitive shell results automatically, install for a specific client. Local-only setup never contacts a Sleek account. Choose one client ID from `claude`, `codex` or `gemini`.

```sh
sleek hooks install claude
sleek hooks status claude
sleek hooks off claude
sleek hooks on claude
sleek hooks uninstall claude
```

Installation adds a session start hook and a shell result hook to user-level JSON settings. Keep the Node executable and Sleek installation in place. Uninstall before moving them. Existing unrelated settings are preserved and the installer rejects symlinks, comments and invalid JSON. Restart the client after installation or removal.

- [Claude Code](https://code.claude.com/docs/en/hooks) uses `PostToolUse` for Bash. The optional privacy launch combines both filters so a shortened result cannot overwrite a masked one.
- [Codex](https://developers.openai.com/codex/hooks/) uses `PostToolUse` feedback for plain Bash output. Review both commands in `/hooks` before they will run. Hook trust stays under your control.
- [Gemini CLI](https://geminicli.com/docs/hooks/reference/) uses `AfterTool` for plain `run_shell_command` results. Gemini can identify the shortened replacement as hook feedback.

Each adapter leaves unsupported results alone. Check the filtered output before relying on line counts or exact formatting. Repetition can be meaningful and savings vary. No native hook is installed by choosing a relay.

For account control, sign in, open **Extras → Advanced setup and optional account linking** and use the command there, including its `--account` origin. Paste the one-time code at the prompt. You can link an existing local installation the same way. Account links start on. Use **Refresh status** and match the installation ID with `sleek hooks status`. The dashboard shows the configured setting and whether it has been fetched. A session start checks the preference with an installation credential and updates the local switch for that client. A failed lookup disables saving. Restart the client after changes. In linked mode, use the account switch instead of local on/off commands. Uninstall removes the matching entries and requests unlinking. If offline, unlink from your account too.

Only linking, preference lookup and removal require the account service. The credential stays in the user's private Sleek settings. The service receives no tool input or output through these calls. Local programs running as you can access those files. A client can still send its own data to its provider.

### Local privacy checks for every agent

In Desktop, open **Mask personal details**. Paste a draft, review the masked version and copy it into any chat. Paste the reply back into the same panel to restore exact placeholders locally. **Clear** removes the mapping. Credentials must be removed before masking.

Run `sleek privacy` for all clients or `sleek privacy codex` for one. The following examples check instructions before launch, review a text file without echoing it, and optionally install an independent prompt check.

```sh
sleek privacy check codex
sleek privacy check --stdin < draft.txt
sleek launch --privacy codex
sleek privacy install codex
sleek privacy status codex
sleek privacy uninstall codex
```

All 14 CLIs accept `--privacy` before the app name. It checks the launch arguments and selected files in the current directory and applies supported session settings. Piped input, future prompts and other context require separate review. For Codex, Gemini, Qwen or Antigravity use `privacy install` with `codex`, `gemini`, `qwen` or `agy` for ongoing prompt checks. Restart the client and review the hook, including in Codex `/hooks`. These checks work independently of savings, routing and account linking. See [agent coverage, setup, sources and limits](PRIVACY.md).

### Personal data checks for Claude Code

Choose **Check for personal data** in Sleek Desktop, then copy and run the command. The second example assumes your manual relay is running.

```sh
sleek launch --redact claude
sleek launch --relay --privacy --redact claude
```

Sleek strips inherited `SLEEK_*` variables including the private gateway path. It sets a non-secret marker for the combined filter. Credentials, provider endpoint, OS time zone and global Claude settings stay unchanged.

- **Prompts.** Claude Code cannot rewrite submitted prompts through a [submission hook](https://code.claude.com/docs/en/hooks#userpromptsubmit). Matching prompts are blocked for review. You can resubmit using the suggested placeholders. The original may still be in local history.
- **Results.** Successful Bash, PowerShell, text Read, Grep, Glob, Edit and Write results are checked for emails, home-directory prefixes, IPv4 addresses and labeled time zones, user names and host names. A likely credential withholds the whole matching text field without a restoration token. Path suffixes stay visible. A repeated value uses the same random placeholder in that session. Known time zones are also masked if later shown without the label.
- **Local replies.** [MessageDisplay](https://code.claude.com/docs/en/hooks#messagedisplay) restores known placeholders in terminal replies. Piped output stays masked unless you deliberately add `--restore-output` before `claude`. Restored text can be sensitive. Check before copying, sharing or following links.
- **Local files.** A text Read makes the values in that file eligible for restoration in a Write or an Edit replacement to the same path. Normal tool permissions still apply. Claude validates Edit search text before hooks, so edit around masked text. Use relative paths. Sleek refuses unresolved placeholders and never substitutes originals into shell commands, paths, network or third-party tool inputs.
- **Lifetime.** The launcher keeps bounded mappings in memory, separated by Claude session, and communicates with hook processes over a local socket. Restarting loses the mapping. A new launch cannot restore old placeholders. If the socket is unavailable the hook can still mask values but cannot restore them.

Tested with Claude Code 2.1.345 on macOS against a local mock model. Check `/hooks` for UserPromptSubmit, PreToolUse, PostToolUse and MessageDisplay. A managed policy, hook timeout, disabled hook or older CLI can prevent filtering. This mode requests no automatic Git snapshot, inline file expansion, usage metrics or error reports. It can affect Git instructions, feature flags and Remote Control.

This is a best-effort filter. The working directory, automatic instructions including `CLAUDE.md`, account, network address, commands, failures, binary attachments, local transcripts and separate telemetry may expose identifying data. Only use projects whose contents you are allowed to share. This does not provide anonymity.

## Local pilot pairing

For the optional local developer sandbox, choose Pair desktop in the local site's account overview. Paste the single-use two-minute code into Desktop code and choose Connect. Pairing and tunnel verification run together. The app exchanges the code on 127.0.0.1:8787, keeps credentials out of the renderer and verifies the tunnel through a private synthetic health endpoint. Only run with the trusted local sandbox on your own computer. The test profile rejects other relay traffic and never enables system TUN. It does not provide internet access. A repeated pairing replaces the prior credential. Importing a normal gateway exits pilot mode.

### Choosing a route

The desktop defaults to AI services only. Choose All traffic to send everything captured by the experimental TUN to your own gateway. In manual relay mode only applications configured to use the proxy are covered. No system-wide kill switch, DNS or IPv6 guarantees. Advanced accepts up to 50 exact domain names. Imported service files and QR links cannot enable broader routing.

Preview with `node sleek.mjs routes --full` or `node sleek.mjs routes --domains=api.openai.com,api.anthropic.com`. The same explicit flags apply to check, start and router export. Local pilot pairing overrides private gateway choices and restricts the relay to the test gateway. Dashboard modes simulate routing independently of system traffic.
