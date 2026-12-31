import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'store-memory/index': 'src/store-memory/index.ts',
    'store-sqlite/index': 'src/store-sqlite/index.ts',
    'kv/index': 'src/kv/index.ts',
    'react-native/index': 'src/react-native/index.ts',
    'testing/index': 'src/testing/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  // Hermes and older Safari: keep syntax conservative.
  target: 'es2020',
  treeshake: true,
  splitting: true,
});
