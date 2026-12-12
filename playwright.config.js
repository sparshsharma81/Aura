import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the real app: production frontend build served by the backend,
 * a dedicated LOCAL database (aura_e2e, re-seeded on every run) and the Docker Redis.
 * Prerequisite: `docker compose up -d`. Run with `npm run test:e2e`.
 */
const PORT = 5070;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'e2e',
  // Tests share one seeded database; run them one at a time for deterministic data.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    command: 'node scripts/e2e-server.js',
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      ...process.env,
      MONGO_URL: 'mongodb://localhost:27018/aura_e2e?replicaSet=rs0&directConnection=true',
      REDIS_URL: 'redis://localhost:6379',
      PORT: String(PORT),
      // Passkeys only work from an allowed origin.
      CLIENT_URLS: baseURL,
      WEBAUTHN_RP_ID: 'localhost',
      WEBAUTHN_ORIGINS: baseURL,
      NODE_ENV: 'development',
      // Many logins per run from one IP; the limits themselves are covered by scripts/security-check.js.
      RATE_LIMIT_DISABLED: 'true',
      SEED_LOCAL_IMAGES: '1',
      LOG_LEVEL: 'warn',
    },
  },
});
