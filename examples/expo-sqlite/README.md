# Expo + SQLite example

The smallest app that syncs one collection with the engine. It uses an in-app
mock server with 2,000 items, so it runs with no backend.

```sh
pnpm --dir ../../packages/engine build
npm install
npx expo install --fix   # aligns react / react-native with the Expo SDK
npx expo start --android
```

What to look at:

- **Status** goes `syncing` → `idle`; turn on airplane mode and it shows `offline`, then resumes.
- **Average page save** is the NFR check: under 50 ms per 100 items on a mid-range Android phone.
- **Edit on server**, then **Sync now** (or background and reopen the app): the edit arrives through delta.
- **Log out** calls `stop({ clear: true })`, which drops cursors and local rows.
- Force-quit during the first backfill, reopen: it resumes from the saved cursor with no gaps.

Not checked yet: this example has not been built or run on a device.
