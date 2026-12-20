# Mobile release scenarios

Pending device and gateway validation. Use disposable signed builds, synthetic profiles, an isolated relay and an owned test destination. No live customer data.

| Condition | Expected observation |
| --- | --- |
| UDP healthy, TCP unavailable | Peer handshake on UDP, no TCP attempts |
| Client UDP denied, relay and peer available | VLESS TLS attempt then peer handshake, same exit and routing scope |
| Slow UDP handshake during TLS negotiation | Completed UDP handshake wins before the switch |
| Wrong certificate, expired chain or wrong hostname | TLS failure, no VLESS credential sent, bounded retries |
| Both paths down or grants revoked | Waiting state, no automatic direct route or false internet success |
| Relay closes, stalls or sends malformed frames | Discard invalid data, close stream and retry UDP |
| Gateway disappears after a handshake | Recovery after timeout, managed profile moves to the other independently keyed peer, legacy single-peer profile stays unavailable |
| Wi-Fi to cellular, airplane mode, sleep and resume | No orphan connection, check fresh handshake and recovery time |
| Disconnect during a dial, rapid reconnect, app rotation | Old session cannot reconnect or alter the new session |
| Profile duplicate, wrong peer, oversized input, malformed options | Invalid input rejected, no silent alternate destination |
| Android selected apps, all apps, approved exclusions | Same allowed and excluded traffic on both carriers, check IPv4, IPv6 and DNS |
| iOS extension restart, Settings start without profile, VPN permission denied | Clear failure or reimport prompt, no stored key |
| Review, dismiss, share, forget and reimport | Only the previewed summary leaves via an explicit share action, old snapshot cleared |
| Sustained transfers and repeated outages | Check memory, battery, queue pressure, application responsiveness and stale sockets |

Record platform, build, scenario, result and sanitized report. Never request raw profiles, device-wide logs or packet contents from customers.


Additional managed enrollment cases include simultaneous redemption of a one-time code, expired pairing, revoked bearer with warm cache, stale or unsigned policy, changed exit or region, duplicate generation with different bytes, and replacement of either gateway. Check that both host leases expire after revocation, diagnostic submissions require confirmation and summaries cannot include arbitrary strings. These scenarios remain unexecuted.

## Local prerequisite

With sibling infra and client checkouts and cached Go dependencies, run `sh pilot/test-mobile.sh` from infra. The race-enabled fixture builds the mobile transport source, checks peer identity, port validation and backup preference, then carries a synthetic HTTP request through the second AmneziaWG peer after losing the first path. TCP socket protection is simulated as unavailable. All actual traffic stays in the local fixture. Keep the device, TLS relay, radio handoff and exit verification scenarios above as release gates.
