# Seller app (Expo)

The phone app for store staff: the order desk of their business, live updates, and a push
notification for every new order (even with the app closed). Customers use the web shop.

| Screen | What it does |
|---|---|
| Sign in | Staff accounts are created from the dashboard's **Team → Invite**. |
| Businesses | Skipped when the person works for one business. |
| Order desk | *To confirm* / *In progress* / *Done*, confirmation countdowns, escalations, pull to refresh. New orders appear instantly (socket) and ring (push). |
| Order | One button for the next step (confirm → ready / out for delivery → delivered & paid), call the customer, open the delivery point on a map, pass the order to another store, cancel with a reason. |
| Settings | Notification status, switch business, sign out (also stops this phone's notifications). |

The app speaks French or English (the phone's language), and the staff member's notifications
follow the same language.

## Develop

Needs Node ≥ 20.19.4 (React Native 0.88).

```bash
npm install
EXPO_PUBLIC_API_URL=http://<your computer's LAN IP>:4100 npx expo start
```

Push notifications need a development build (`npx expo run:android` / `run:ios`, or
`eas build --profile development`); in Expo Go the desk works but does not ring.

Checks: `npm run typecheck`, `npm test` (order-desk rules), `npx expo-doctor`, `npm run bundle`
(builds the real Android/iOS JavaScript bundles). CI runs all four.

## Build and publish (EAS)

```bash
npx eas-cli@latest init                      # once: creates the EAS project, prints its ID
EAS_PROJECT_ID=<id> EXPO_PUBLIC_API_URL=https://api.example.com APP_NAME="Souk Seller" \
  APP_ID=com.yourcompany.seller npx eas-cli@latest build --platform all
npx eas-cli@latest submit --platform all     # to the Play Store / App Store
```

Push credentials: EAS generates the iOS push key; for Android, upload the Firebase (FCM v1)
service account in the EAS project settings. The API sends pushes through Expo: set
`PUSH_DRIVER=expo` and `EXPO_ACCESS_TOKEN` (an Expo access token with push permission) on the
API and worker.

Rules for changes: add libraries with `npx expo install <package>` (SDK-compatible versions);
never edit `ios/` or `android/` by hand (they are generated from `app.config.ts`).
