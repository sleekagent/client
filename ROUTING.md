# Split routing

Desktop, iOS 17+ and Android 13+ offer local IP bypass on each manual connection. With suggestions enabled, the app contacts Cloudflare over HTTPS before starting the tunnel. Cloudflare sees the connecting IP. The client reads the country code and discards the trace. An existing VPN, relay or mobile carrier can change this estimate. No GPS permission is needed.

Approve the prompt to send matching destination IPs directly for this session, including traffic from selected apps. Those destinations can see your regular public IP. Decline or let detection fail to keep the normal routing policy. Disconnect and reconnect after changing networks to get a new estimate. Disable suggestions to skip the lookup. Desktop also has a manual country selector. Manually choosing mainland China adds mainland domain rules. The automatic prompt always covers IPs alone.

The country lists are pinned MetaCubeX snapshots. Downloading one discloses the selected country and connecting IP to GitHub. Desktop caches verified files. The native apps fetch the list each time you approve. If the list cannot load or the system rejects a large route table, retry with **Keep in VPN**. Shared hosting, CDNs and changing allocations limit accuracy. In a desktop relay, a hostname without an available destination IP can miss the IP rule.

## Choose a scope

- **AI services only** starts with the exact API hosts of selected providers. Optionally include listed chat, login and file hosts. Desktop and CLI check the signed catalog at startup and daily while running. A failed check leaves the last verified list or bundled copy in use.
- **Selected apps** uses bundle paths under Contents on macOS with automatic TUN routing. Helpers outside the bundle and processes the engine cannot identify can miss the rule. Native Android uses installed package selection.
- **Smart** combines app selection with AI destinations across other apps. Available on macOS and in generated Android sing-box profiles.
- **All traffic** uses the gateway for captured traffic after any approved exception. A manual relay only covers apps using that relay. TCP-only paths can block UDP.
- **Custom** accepts exact hostnames. Managed desktops need a signed Full or Pro plan for any scope beyond AI services. The local synthetic pilot has separate fixed rules.

## CLI examples

```sh
node sleek.mjs country
node sleek.mjs routes --full --direct-country=JP
node sleek.mjs routes --smart --app=/Applications/Claude.app --expanded
node sleek.mjs mobile choices.json private.json --platform=android --smart --app=com.openai.chatgpt --expanded --direct-country=JP
node sleek.mjs mobile choices.json private-ios.json --platform=ios --full
```

The country command prints a suggestion. Apply it explicitly with --direct-country. CN on the CLI includes mainland domains. Use start in place of routes to connect with SLEEK_GATEWAYS set to your private gateway file.

Private sing-box exports require a personal REALITY gateway and a choices file with protocol reality and selected services. Keep these files private. Country selections in an export are fixed until regenerated. The mobile client fetches API rules daily over HTTPS. Extra chat hosts are embedded at export time. Third-party clients do not check Sleek's catalog signature. Public rule links carry no private connection settings or local exceptions.

The [native pilot](mobile/README.md) uses AmneziaWG. Personal iOS has no arbitrary app picker. Validate real traffic, DNS, IPv6, large route sets and network changes on devices before distribution.

## Managed gateway availability

On macOS and Linux a signed profile with both healthURL and backupHealthURL defaults to Auto when selected. The CLI honors a protocol chosen in the local settings. The operator pin must match both HTTPS destinations. Windows users can select an individual transport. Existing single-site profiles retain their earlier behavior.

In Auto, both gateways check both operator sites. A successful check requires HTTP 204. The client keeps a working route when the other recovers, and switches new connections when only the other works. If neither verifies, it reports the failure and retries the protected paths. The selector contains no direct option. Normal split-routing choices still apply. A broken stream may need the user to resume it. The client never replays a submitted request. The probes reveal their timing and gateway exit IP to the operator sites.

Use `node sleek.mjs diagnose 403` with an observed HTTP status for offline guidance. This command makes no request and needs no account data.

For an optional second public catalog source, install `~/.config/sleekagent/feed-mirror.json` containing an object such as `{"origin":"https://mirror.example.test"}`. Use an operator-approved origin with no path or trailing slash. Both sources see a catalog request and its source IP. Requests carry no subscription or gateway secrets. Remove the file to return to the primary alone. New downloads require a valid signature and an issue date within the last 30 days. On failure the client retains verified rules, including the bundled copy if needed. The catalog cannot extend a lease or replace a gateway. Country snapshots use their existing pinned URLs.
