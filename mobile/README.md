# Dosi Inventory for Android, iPhone and iPad

Both apps package the phone interface from `inventory/web` at build time. Android serves it from the APK for the dashboard URL. iOS loads it from the application bundle with the same HTTPS base URL. Sign-in, inventory records, images and settlements use [Dosi Inventory](https://inventory.dosispices.site/dashboard/). Each device signs in separately and requires an internet connection. There is no offline sales queue.

## Before rollout

Use Node.js 22 or later on the build machine. Both Gradle and Xcode run `mobile/bundle.mjs` automatically. Keep the project directories together and rebuild both apps for UI changes. Server changes require a separate deployment. Follow [the inventory upgrade notes](../inventory/README.md) before deploying. The app projects contain no database credentials, setup keys or employee passwords.

The dashboard also has a standalone web app manifest. After deploying, open the HTTPS dashboard in Chrome on Android or Safari on iOS and choose **Add to Home Screen**. On iPhone look in the Share menu. This gives staff a home-screen option without a native build.

## Phone interface

Run Start-Inventory.cmd and open [the local phone layout](http://127.0.0.1:4080/dashboard/?mobile=1). This uses your local inventory database. Saves affect local records. The standard desktop link keeps the worksheet. Both installed apps and screens up to 930 pixels wide use the touch layout.

Choose a client beside the date or search for one. Expand a spice, select Sold or Returns, then tap plus or minus or type a daily total. Tap a size to edit price and see stock details. Save once for the selected client. Changes to other clients stay in separate drafts until you reload or sign out. Tap the profile icon or More for theme, sign-out, and founder controls. Stock remains shared.

In Clients, choose Settlements to see bills, receipts and outstanding balances. Tap the shop to record a full or partial payment. Only the founder can reverse receipts. Analysis has expandable filters and a CSV export. Activity shows corrections and transactions.

## Build both apps

The manual GitHub Actions workflow **Build Dosi Inventory apps** is defined in `.github/workflows/inventory-mobile.yml`. It needs the mobile projects and workflow on the repository's default branch. Its outputs are a debug APK for Android testing and an iOS Simulator app for a Mac. It does not publish to either store. A fresh runner can generate a different Android debug signing key. Use a consistent private signing key for upgrades on employee devices.

### Android

On Windows, the app can also be built offline from the repository root with Android Studio's bundled JDK, SDK Build Tools 36.0.0 and SDK Platform 36 or 37.

```sh
node mobile/android/build-debug.mjs
```

This produces `mobile/android/app/build/outputs/apk/debug/DosiInventory-debug.apk` and verifies its signature and alignment. It uses the platform WebView message channels for CSV export and haptics. Deploy the matching dashboard for those features. The test key lives in `mobile/android/.gradle/dosi-debug.keystore`. Keep it to update the same test installation. This key is for debugging only.

#### Gradle build

Open `mobile/android` in Android Studio with JDK 17, Gradle 8.13 and Android SDK 36 installed. The project uses the installed Gradle distribution. From the repository root run

```sh
gradle -p mobile/android :app:assembleDebug :app:lintDebug
```

The test APK is at `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. For distribution, use Android Studio's signed bundle or APK wizard. Keep signing keys outside Git. Use a current Android System WebView on Android 9 or newer.

### iPhone and iPad

Open `mobile/ios/DosiInventory.xcodeproj` in Xcode on a Mac. The target requires iOS 16 or newer. Choose the DosiInventory scheme and an iPhone or iPad simulator. For physical devices select the owner’s development team under Signing & Capabilities and use an available bundle identifier. For TestFlight select a generic iOS device, archive and distribute through Xcode Organizer using the owner's Apple Developer account. The simulator zip cannot be installed on a phone.

## Verification

Run `node tests/inventory-mobile.mjs` from the repository root to check the shared export format, icons and project references. Run `node tests/inventory-bundle.mjs` to test the packaged interface against both API versions. Pass an extracted `dashboard.html` as the first argument to compare it with the current sources. The Windows icon packaging script uses the original Dosi logo.

The phone-checks job runs a two-session controller test against PostgreSQL and drives the dashboard in Chromium and WebKit at widths from 320 to 768 pixels. It saves screenshots from synthetic data as a separate artifact. Browser checks cover the shared web interface. The native document picker and haptics still require real devices.

Before distributing, point both projects at the same authorized HTTPS staging dashboard and use disposable records. Restore the inventory domain in both projects for release.

1. Sign in as founder and employee on separate devices. Verify founder-only controls.
2. Set a price, select one client and enter two different packs. Save once. Check shared stock and that client's bill on the other device.
3. Record a partial receipt, check remaining dues, and verify that only the founder can reverse it.
4. Export inventory and filtered analysis to Files. Confirm rupee amounts and client names.
5. Rotate the phone, open the keyboard and check the Save button. Background the app and resume. Check the connection error and Retry with Wi-Fi off and back on. Sign out and verify that the next user cannot see the prior account.
