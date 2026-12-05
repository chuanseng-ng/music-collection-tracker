import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      globals: false,
      // Process only index.css so the contrast test can read it via ?raw; other CSS stays stubbed.
      css: { include: [/index\.css/] },
      setupFiles: ['./src/test/setup.ts'],
      include: [
        'src/**/*.test.{ts,tsx}',
        'supabase/functions/_shared/**/*.test.ts',
        'supabase/functions/*/handler.test.ts',
        'workers/**/*.test.ts',
      ],
      env: {
        // Dummy values so modules that read env can load in tests. Not secrets.
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'test-anon-key-not-a-secret-0000',
      },
    },
  }),
)
