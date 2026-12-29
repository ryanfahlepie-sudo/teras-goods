import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';
import { ORIGIN, PORT, SITE_KEY } from './e2e/playedGateway.ts';

const next = `"${process.execPath}" node_modules/next/dist/bin/next`;
// Set this to use a Chromium that is already on the machine instead of the one this Playwright version downloads.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { baseURL: ORIGIN, launchOptions: executablePath ? { executablePath } : {} },
  projects: [
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `${next} build && ${next} start -p ${PORT}`,
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEXT_DIST_DIR: '.next-e2e',
      NEXT_PUBLIC_TENSORPASS_SITE_KEY: SITE_KEY,
      QUOTE_SECRET: randomBytes(32).toString('base64url'),
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
