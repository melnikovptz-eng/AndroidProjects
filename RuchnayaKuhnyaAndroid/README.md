# Ручная кухня Елены — Android admin

Native Android shell for the existing admin website. The order-management UI is loaded from
https://ruchnaya-kuhnya.vercel.app/admin-app.html inside WebView; the native service is responsible
for background order polling and audible alerts.

## Current implementation
- Android package: `ru.ruchnayakuhnya.admin`
- Android 8.0+ (minSdk 26), target API 35
- Uses the existing admin session cookie (`rk_admin`) from WebView; no passwords or API secrets are stored by the native app.
- When “Следить за заказами” is enabled, a foreground service polls `GET /api/orders` every 10 seconds.
- First successful poll establishes a baseline to avoid announcing old orders. Subsequent new orders in `awaiting_confirmation` trigger a high-priority notification, vibration and optional looping alarm sound.
- Notification action “Отключить сигнал” silences the alarm; order status must still be changed in the admin screen.
- Settings: monitoring on/off, sound, repeat-until-acknowledged, vibration, test sound, battery-optimization and Android notification settings.

## Build
GitHub Actions workflow: `.github/workflows/build-ruchnaya-kuhnya-android.yml`.
Artifact name: `RuchnayaKuhnya-admin-debug`.

## Important Android limitations
The 10-second interval is the requested polling interval, not a hard real-time guarantee. Doze, vendor battery management, loss of network, expired admin session, notification permission, or force-stop can delay/stop checks. On TECNO, allow notifications, autostart/background activity, and unrestricted battery use. A foreground-service notification remains visible while monitoring is enabled.

## Manual acceptance checks still required
1. Sign in to the app and enable monitoring.
2. Confirm first poll does not alert on existing orders.
3. Create a fresh test order and confirm alert arrives within normal network/poll delay.
4. Verify alarm repeats, “Отключить сигнал” silences it, and vibration follows its setting.
5. Lock screen and leave app in background; repeat test with battery optimization disabled.
6. Disable monitoring and verify foreground service stops.
