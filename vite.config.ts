import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// `--mode live` builds the real service: the demo storage is swapped for Supabase (src/data/remote.ts),
// using the address and public key in .env.live. Every other command builds the demo, which needs no server.
export default defineConfig(({ mode }) => {
  const live = mode === 'live';
  if (live) {
    const env = loadEnv(mode, process.cwd());
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_KEY)
      throw new Error('The live version needs a file named .env.live. Copy .env.live.example and fill in the two lines (see SUPABASE-SETUP.md).');
    if (env.VITE_SUPABASE_KEY.startsWith('sb_secret_')) throw new Error('.env.live holds the SECRET key. Use the publishable key (sb_publishable_...).');
  }
  return {
    plugins: [react()],
    base: './',
    worker: { format: 'es' },
    resolve: live ? { alias: [{ find: /^(.*\/)?data\/store$/, replacement: fileURLToPath(new URL('./src/data/remote.ts', import.meta.url)) }] } : {},
    build: { target: 'es2022', chunkSizeWarningLimit: 1400, outDir: live ? 'dist-live' : 'dist' },
  };
});
