import { expect, test } from '@playwright/test';

import { api, login } from './helpers.js';

/**
 * Counts the real API requests the browser makes for common flows. With TanStack Query these
 * are cached, deduplicated and debounced; the numbers are printed so they can be compared
 * with a run on the previous implementation.
 */
const countRequests = (page) => {
  const counts = { feed: 0, comments: 0, search: 0, profile: 0 };
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname === '/api/v1/post/all') counts.feed += 1;
    else if (/\/comment\/all$/.test(pathname)) counts.comments += 1;
    else if (pathname === '/api/v1/user/search') counts.search += 1;
    else if (/\/api\/v1\/user\/[a-f0-9]{24}\/profile$/.test(pathname)) counts.profile += 1;
  });
  return counts;
};

const nav = (page, name) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true });

test('going Home -> Profile -> Home reuses the cached feed instead of refetching it', async ({ page }) => {
  const counts = countRequests(page);
  await login(page);
  await expect(page.getByTestId('post').first()).toBeVisible();

  await nav(page, 'Profile').click();
  await expect(page).toHaveURL(/\/profile\//);
  await nav(page, 'Home').click();
  await expect(page.getByTestId('post').first()).toBeVisible();

  console.log(`[net] feed requests for Home->Profile->Home: ${counts.feed}`);
  expect(counts.feed).toBe(1);
});

test('reopening a post reuses its cached comments', async ({ page }) => {
  const counts = countRequests(page);
  await login(page);
  let target;
  let cursor = null;
  for (let i = 0; i < 10 && !target; i += 1) {
    const data = await api(page, `/api/v1/post/all${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    target = data.posts.find((p) => p.commentCount > 25);
    cursor = data.nextCursor;
  }
  await page.goto(`/p/${target._id}`);
  counts.comments = 0;
  const open = page.getByRole('button', { name: `View all ${target.commentCount} comments` });

  for (let i = 0; i < 3; i += 1) {
    await open.click();
    await expect(page.getByRole('dialog').getByTestId('comment').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  console.log(`[net] comment requests for opening one post 3 times: ${counts.comments}`);
  expect(counts.comments).toBe(1);
});

test('typing in search sends one debounced request, not one per keystroke', async ({ page }) => {
  const counts = countRequests(page);
  await login(page);
  await nav(page, 'Search').click();
  const box = page.getByPlaceholder('Search users...');
  await expect(box).toBeVisible();
  await expect(page.getByText('Searching...')).toHaveCount(0);
  counts.search = 0;

  const finalResponse = page.waitForResponse((res) => res.url().includes('query=user05'));
  await box.pressSequentially('user05', { delay: 60 }); // 6 keystrokes
  await finalResponse;
  await page.waitForTimeout(500); // let any straggler requests show up in the count
  console.log(`[net] search requests for typing 6 characters: ${counts.search}`);
  expect(counts.search).toBe(1);
});
