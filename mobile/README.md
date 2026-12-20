# Native pilot apps

Android 10+ and iOS 17+ use the pinned AmneziaWG tunnel libraries in prepare.sh. These are local engineering builds. No store release, device validation or background reconnect guarantee.

Import only a trusted, privately delivered device-specific mobile.conf. It must contain one peer, an endpoint, DNS, a tunnel address and both default routes. Remove the source from shared storage, backups and trash. Import does not authenticate the issuer. The apps pass the configuration in memory and do not deliberately persist the private key. The OS can retain a VPN settings entry. Reimport after losing process state.

* Android requires an explicit choice of launcher apps or All apps. All connections from selected packages are included. Separate browser sign-in or downloads may go direct. Disconnect before changing scope. The app list stays on the phone.
* iOS uses a Network Extension for full tunneling. The app supplies session options when connecting. Starting from Settings alone cannot supply the profile.
* A tunnel status does not establish connectivity. Neither app implements a kill switch, service-domain selection, automatic protocol fallback or a local proxy. Only issue these profiles for approved general internet access. A peer without IPv6 forwarding may block IPv6.

## Build from a clean private copy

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
