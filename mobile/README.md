# Native pilot apps

Android 10+ and iOS 17+ use the pinned AmneziaWG tunnel libraries in prepare.sh. These are local engineering builds. No store release, device validation or background reconnect guarantee.

## Managed enrollment

Use **Devices → Pair phone** in the portal, then enter the one-use code in the app within ten minutes. The owner must issue a signed configuration before the first connection. Refresh gateways to fetch an approved update. Each connection checks for updates. Temporary outages permit a cached, signed, unexpired configuration. An authorization denial clears the pairing. A new phone key is generated on-device and stored with the bearer and cached bundle in Android Keystore-backed encrypted storage or iOS Keychain. Forget profile clears local credentials. Revoke the device separately through the portal.

Managed profiles carry two independent server keys and two TLS endpoints. Each gateway can forward to its own local UDP peer. The connection tries the last healthy gateway observed during this app session first. Enable **Try the second gateway first** to override the initial choice. Fallback can change the peer without replacing the VPN interface. Both paths depend on the configured exit. Signed updates pin the assigned region and exit ID. The preview app targets the Savage Apps Worker. There is no automatic renewal of operator approval after 24 hours.

## Manual import

Import only a trusted, privately delivered device-specific mobile.conf. It must contain one peer, an endpoint, DNS, a tunnel address and both default routes. Remove the source from shared storage, backups and trash. Import does not authenticate the issuer. Manual profiles stay in memory. The OS can retain a VPN settings entry. Reimport after losing process state.

* Android requires an explicit choice of launcher apps or All apps. All connections from selected packages are included. Separate browser sign-in or downloads may go direct. Disconnect before changing scope. The app list stays on the phone.
* iOS uses a Network Extension for full tunneling. The app supplies session options when connecting. Starting from Settings alone cannot supply the profile.
* A tunnel status does not establish connectivity. Neither app implements a kill switch, service-domain selection or a local proxy. Only issue these profiles for approved general internet access. A peer without IPv6 forwarding may block IPv6.

See [country suggestions](../ROUTING.md) for the optional IP bypass on iOS and Android 13+. Approved destination ranges take priority over full and selected-app routing. Large lists can exceed OS limits.

## Recovery and support

Automatic fallback appears only for a paired profile. It defaults on for that profile. Disable it before connecting for UDP only. Keep the comment in the private .conf file intact. Never include that file in support requests.

The VPN tries AmneziaWG over UDP first. On initial handshake timeout (about 14 seconds), the shared bridge tries the provisioned VLESS UDP relay over verified TLS 1.3. The same VPN interface, device keys, DNS, app selection and exclusions remain in effect. A successful handshake confirms peer authentication only. It cannot establish that an AI service is reachable.

The bridge waits up to about 35 seconds for a fallback handshake. A stream failure or stale handshake (about 185 seconds) prompts recovery. Retries back off up to two minutes. The relay is sticky while healthy. Disconnect and reconnect to prefer UDP again. The app never intentionally switches to a direct connection as recovery. OS VPN teardown may restore ordinary connectivity. This is not a kill switch. Legacy single-peer fallback files still rely on one VPN peer. The paired profile uses IPv4 endpoints and a reachable IPv4 network is required.

Open **Review diagnostics** before or after disconnecting. The app keeps the latest summary in memory. Importing another profile or forgetting it clears the summary. **Share report** opens the system chooser. The report includes the app and OS version, transport state, last error category and attempt and switch counts when available. It excludes credentials, timestamps, IP addresses, selected apps, destinations, country and traffic contents. No automatic uploads. An OS share target can receive the report once selected.

Paired customers can choose **Send to support** and approve the specific diagnostic fields. The portal associates the summary with the device and issues a reference. Reports are visible for seven days and removed by hourly cleanup. External sharing via the OS is separate. No support report is uploaded automatically.

## Build from a clean private copy

Both targets require Python 3 for bridge/install.py. This integrates the shared Go carrier and diagnostic fields with the pinned sources. Review upstream changes before changing either revision.

Copy this folder outside the client checkout before preparing either target. Use a fresh directory per build. Never package vendor sources, profiles or build output with the desktop application.

Android requires JDK 21, Android SDK and NDK 27.1.12297006. Set ANDROID_HOME and JAVA_HOME. The macOS helpers adapt the upstream file lock and checksum commands and require Python 3.

```sh
./prepare.sh android
if [ "$(uname)" = Darwin ]; then export PATH="$PWD/mac-tools:$PATH"; fi
(cd vendor/android && ./gradlew --no-daemon :sleek:assembleDebug)
```

The debug APK is under android/build/outputs/apk/debug. For Apple use Xcode, XcodeGen and Go on macOS.

```sh
./prepare.sh apple
xcodebuild -project ios/SleekAgent.xcodeproj -scheme SleekAgent -configuration Debug \
  -destination 'generic/platform=iOS' -derivedDataPath "$PWD/derived" CODE_SIGNING_ALLOWED=NO build
```

A device build needs an Apple signing team, both app identifiers, matching provisioning profiles and the packet tunnel entitlement. Keep signing credentials outside this tree. The two LICENSE files cover upstream Android and Apple projects respectively. Complete transitive dependency, notices and distribution review before shipping.
