# Sleek Agent

Desktop and command-line clients for local AI tools. The client builds a scoped profile and runs the separately installed [Mihomo engine](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.35). The default is [AmneziaWG](https://docs.amnezia.org/documentation/amnezia-wg/). VLESS over TCP with verified TLS is an optional Xray-compatible path.

## Desktop beta

Use Node 24. Install Mihomo 1.19.35 separately at ~/.config/sleekagent/bin/mihomo (mihomo.exe on Windows). From this folder run `npm ci` then `npm run desktop`. Run `npm run bundle` to produce a local application for your current platform. Mac arm64 has been exercised. Windows and Linux builds need platform testing. Keep the GUI unprivileged.

Import your gateway and optionally a website route selection. The app holds gateway data in the main process. Scanning a QR code transfers a public rule URL only. Install a compatible client and your own gateway separately on the destination. [Mobile and router setup](https://github.com/sleekagent/configs).

Automatic mode asks the operating system for a TUN device and route changes. No local HTTP or SOCKS port is configured. This mode requires an appropriately authorized core and is experimental. It uses hostname metadata to select API connections. Encrypted hostnames or direct IP use can prevent matches. If TUN access is unavailable, choose manual relay mode. Never run the GUI as root.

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
sleek launch claude
sleek launch --relay codex
sleek launch agy
sleek launch hermes
sleek launch openclaw
```

This invokes an installed CLI by name on PATH without a shell. Extra arguments pass through unchanged. Use --relay only with your own manual relay already active. The port check confirms a listener, not its identity. Only the child and its descendants inherit the new proxy settings. Existing proxy exceptions still apply. Some apps ignore proxy variables. No authentication or API endpoint is changed. Only the two exact API destinations are selected. Native subscription connectivity needs separate testing.

Paste short diagnostic excerpts into Token Saver for automatic local cleanup and choose Copy result after review or pipe text into `sleek save`. The filter strips terminal colors and collapses adjacent duplicates, preserving common error lines. It reports bytes removed. It does not intercept agent traffic, estimate bills, persist originals or modify files. Keep your original output and review the result before sharing. The CLI expects bounded input and passes invalid UTF-8 and inputs over 4 MiB through unchanged.

### Personal data checks for Claude Code

Choose **Check for personal data** under **Launch an agent** in Sleek Desktop, then copy and run the command. You can also start the installed CLI directly. The second command assumes the manual relay is already running.

```sh
sleek launch --redact claude
sleek launch --relay --redact claude
```

Sleek drops its own `SLEEK_*` variables from the environment of launched agents and the routing engine, including the private gateway path. Other environment variables remain available. The optional `--redact` flag adds two [local hooks](https://code.claude.com/docs/en/hooks) to this Claude Code session only. It leaves sign-in, the API endpoint, the system time zone and global settings alone.

- A matching prompt is blocked for you to edit. A blocked prompt may still appear in local history. Avoid putting sensitive text on the command line.
- In successful Bash text results, matching values become `[email]`, `[home]` or `[time zone]` before the model sees them. Examples include `person@example.org`, `/Users/Example/src`, `/home/example/work`, `C:\Users\Example\src` and `TZ=Europe/Paris`. The path suffix stays visible.
- The launcher requests [no automatic Git snapshot](https://code.claude.com/docs/en/env-vars), which also removes built-in commit and PR instructions. It opts out of [usage metrics and error reports](https://code.claude.com/docs/en/data-usage). This can affect feature flags and Remote Control. A tool can still run Git.

Tested with Claude Code 2.1.345 on macOS using a local mock model. Check `/hooks` for both `UserPromptSubmit` and `PostToolUse` before relying on them. Older versions, managed settings, disabled hooks, interruptions or hook failures can prevent filtering. Avoid bare mode, safe mode and an additional `--settings` flag. This option applies to the CLI launched by Sleek, including the command copied from Sleek Desktop. It does not configure Anthropic's separate Desktop app.

This is a best-effort check. It can miss data or mask useful output. The working directory, account, network address, automatic context, attachments, files read with other tools, commands, failed calls and organization telemetry can still contain identifying data. It does not provide anonymity. Use a dedicated project directory containing only files you are allowed to share.

## Local pilot pairing

For the optional local developer sandbox, choose Pair desktop in the local site's account overview. Paste the single-use two-minute code into Desktop code and choose Connect. Pairing and tunnel verification run together. The app exchanges the code on 127.0.0.1:8787, keeps credentials out of the renderer and verifies the tunnel through a private synthetic health endpoint. Only run with the trusted local sandbox on your own computer. The test profile rejects other relay traffic and never enables system TUN. It does not provide internet access. A repeated pairing replaces the prior credential. Importing a normal gateway exits pilot mode.

### Choosing a route

The desktop defaults to AI services only. Choose All traffic to send everything captured by the experimental TUN to your own gateway. In manual relay mode only applications configured to use the proxy are covered. No system-wide kill switch, DNS or IPv6 guarantees. Advanced accepts up to 50 exact domain names. Imported service files and QR links cannot enable broader routing.

Preview with `node sleek.mjs routes --full` or `node sleek.mjs routes --domains=api.openai.com,api.anthropic.com`. The same explicit flags apply to check, start and router export. Local pilot pairing overrides private gateway choices and restricts the relay to the test gateway. Dashboard modes simulate routing independently of system traffic.
