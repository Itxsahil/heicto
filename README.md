# HEICto

A small Android app that converts HEIC/HEIF photos (for example from an iPhone) to **JPG, PNG or WebP**, in bulk and entirely on the phone.

- **Bulk in, bulk out:** pick many photos, a whole folder, or share them to HEICto from any app. Save all results to the Gallery, a folder of your choice, one ZIP file, or share them.
- **Full quality:** photos are never resized.
  - **PNG**: lossless, every pixel is kept exactly.
  - **WebP**: lossless on Android 11+ (quality setting on Android 9–10).
  - **JPG**: quality 100 by default (adjustable 70–100). It looks identical, but it isn't bit-for-bit exact.
  - 10-bit HDR photos are saved as standard 8-bit colour, because Android's JPG, PNG and WebP encoders are 8-bit.
- **Metadata:** date, camera and lens info are copied over. Location is optional and off by default.
- **Private:** the app has no `INTERNET` permission, so it cannot upload anything. Temporary copies live in the app cache and are deleted when you start a new batch.
- **Background:** a batch keeps running with a progress notification if you leave the app.

## Requirements

- Android 9 (API 28) or newer. That's the first version with a built-in HEIF decoder.
- To build: JDK 17 and the Android SDK (compileSdk 35).

## Build

```bash
./gradlew assembleDebug          # APK at app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest      # unit tests
```

Every push to `master` runs the **Android build** GitHub Actions workflow. It runs the unit tests and lint, builds the debug APK, and attaches it to the run as the `HEICto-debug-apk` artifact. Download that artifact to install the app on a phone. You'll need to allow installing from unknown sources.

## How it works

| Step | Code |
| --- | --- |
| Pick files / folder / shared items | `MainActivity`, `convert/SourceResolver.kt` |
| Decode HEIC at full size (`ImageDecoder`) | `convert/HeicConverter.kt` |
| Encode JPG / PNG / WebP (`Bitmap.compress`) | `convert/HeicConverter.kt` |
| Copy EXIF (`ExifInterface`) | `convert/HeicConverter.kt` |
| Batch queue, 1–2 photos at a time depending on memory | `work/ConversionEngine.kt` |
| Foreground service + notification | `work/ConversionService.kt` |
| Save to Gallery / folder / ZIP / share | `export/Exporter.kt` |
| UI (Jetpack Compose, Material 3, light + dark) | `ui/` |

## Project layout

```
app/src/main/java/com/heicto/app/
├── MainActivity.kt        screens, pickers, incoming share intents
├── HeictoApp.kt           app singletons
├── convert/               decoding, encoding, file names
├── work/                  batch engine + foreground service
├── export/                Gallery / folder / ZIP / share
├── data/Prefs.kt          settings and recent conversions
├── model/                 data types
└── ui/                    view model, theme, screens
```
