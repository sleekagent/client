# Sleek Agent

A small command-line client for local AI tools. The client builds a scoped profile and runs the separately installed [Mihomo engine](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.35). The default is [AmneziaWG](https://docs.amnezia.org/documentation/amnezia-wg/). VLESS over TCP with verified TLS is an optional Xray-compatible path.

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

Set the proxy for the agent process only, for example `HTTPS_PROXY=http://127.0.0.1:17890 your-agent`. Check that your agent honors this setting for streaming and child processes. Other software keeps using its ordinary network. The local listener has no authentication. Run it on a trusted single-user machine. Stop with Ctrl+C.

## Two separate files

- **Route selection** · [example.json](example.json) accepts services anthropic and openai. Set protocol to amneziawg (default), vless or auto. Incoming route files cannot select an arbitrary remote address, add hosts, enable TUN or supply credentials. Only the two API hostnames shown by the routes command are covered. Hosted chat and browser authentication may use different domains.
- **Private gateway data** · Get access from an authorized gateway operator. Use a separate private file. For JSON, use the following fields. It must contain an amneziawg object for the default mode or a vless object for VLESS. Never commit this file. An export of route choices from the preview site carries no tunnel access.

For amneziawg, copy the provider's [Mihomo WireGuard fields](https://wiki.metacubex.one/en/config/proxies/wg/) server, port, ip, private-key, public-key and amnezia-wg-option. Set the option's version to 2 or 3 according to the issued settings. Mihomo uses 3 for the version 3 family including supported 3.1 options. Optional fields are ipv6, pre-shared-key, mtu and persistent-keepalive. This is a JSON adapter for a single peer. Alternatively set SLEEK_GATEWAYS to a native AmneziaWG .conf file for a single full-range peer. The reader maps supported 2.x and 3.x fields and rejects extra hooks, unknown fields, multiple peers or restricted AllowedIPs. It keeps local DNS settings in place. The route selection still decides which API calls use the peer. Encrypted share links require an operator export.

For vless, supply server, port, uuid and optionally servername for the verified certificate. This build supports TCP with TLS. For auto, provide both entries and an operator-approved healthURL returning 204 over HTTPS. The core checks the paths at 120-second intervals and prefers AmneziaWG. Auto can change the observed IP. Keep it off for dedicated addresses unless the operator has verified that both paths keep the same exit. Failed streaming requests need application-level recovery.

## Reliability boundaries

No direct choice exists inside the fallback group. Missing domains, unsupported clients, IP literals, DNS and a stopped local proxy can still change how a request leaves the device. Do not treat this as a kill switch. The experimental --tun option asks Mihomo to change system routes and inspect host metadata. It requires OS privileges and has only been syntax checked. Leave it off for agent-only use. A private temporary directory holds a generated config while the process runs. An abrupt kill can leave it behind.

Checked with Mihomo 1.19.35 on macOS arm64. Synthetic tests checked configuration parsing and loopback routing, without a production gateway. Real connectivity, throughput and availability on any particular network remain unverified. No third-party client code or binaries are distributed here. Use only on networks and services you are authorized to access.
