import { expect } from '@playwright/test';

export const PASSWORD = 'Password123!';

/** Logs in through the UI and waits for the feed. */
export const login = async (page, username = 'user01') => {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(`${username}@example.test`);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
};

/** Screenshot once finite animations (dialog/toast fade-ins) have finished; spinners are skipped. */
export const shot = async (page, name) => {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  await page.screenshot({ path: `e2e/screenshots/${name}.png` });
};

/** JSON from the API using the page's session cookie. */
export const api = async (page, path) => {
  const res = await page.request.get(path);
  expect(res.ok(), `${path} -> ${res.status()}`).toBeTruthy();
  return res.json();
};
