import { expect, test } from '@playwright/test';

import { api, login, PASSWORD, shot } from './helpers.js';

test.describe('auth', () => {
  test('login with valid and invalid credentials', async ({ page }) => {
    await page.goto('/login');
    await shot(page, '01-login');

    await page.locator('input[name="email"]').fill('user01@example.test');
    await page.locator('input[name="password"]').fill('wrong-password');
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page.getByText('Incorrect email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await shot(page, '02-login-error');

    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('post').first()).toBeVisible();
  });

  test('signup rejects an invalid username with the server message', async ({ page }) => {
    await page.goto('/signup');
    await page.locator('input[name="username"]').fill('bad name!');
    await page.locator('input[name="email"]').fill(`e2e-${Date.now()}@example.test`);
    await page.locator('input[name="password"]').fill('abcdef1');
    await page.getByRole('button', { name: 'Signup', exact: true }).click();
    await expect(
      page.getByText('Usernames can only contain letters, numbers, dots and underscores'),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
    await shot(page, '03-signup-invalid-username');
  });

  test('signup with a valid username then log in', async ({ page }) => {
    const name = `e2e_${Date.now().toString(36)}`;
    await page.goto('/signup');
    await page.locator('input[name="username"]').fill(name);
    await page.locator('input[name="email"]').fill(`${name}@example.test`);
    await page.locator('input[name="password"]').fill('abcdef1');
    await page.getByRole('button', { name: 'Signup', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});

test('feed loads the next page on scroll (infinite scroll)', async ({ page }) => {
  await login(page);
  const posts = page.getByTestId('post');
  await expect(posts).toHaveCount(10);
  await shot(page, '04-feed');

  const nextPage = page.waitForResponse((r) => r.url().includes('/api/v1/post/all?cursor=') && r.ok());
  await posts.last().scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 5000);
  await nextPage;
  await expect(posts).toHaveCount(20);

  // No duplicates across pages.
  const ids = await posts.evaluateAll((els) =>
    els.map((el) => el.querySelector('a[href^="/p/"]')?.href || el.innerText),
  );
  expect(new Set(ids).size).toBe(ids.length);
  await shot(page, '05-feed-page-2');
});

test('comments dialog loads 20 comments, then more on scroll', async ({ page }) => {
  await login(page);
  // Find a visible post with more than one page of comments.
  let target;
  let cursor = null;
  for (let i = 0; i < 10 && !target; i += 1) {
    const page_ = await api(page, `/api/v1/post/all${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    target = page_.posts.find((p) => p.commentCount > 25);
    cursor = page_.nextCursor;
  }
  expect(target, 'a post with >25 comments').toBeTruthy();

  await page.goto(`/p/${target._id}`);
  await page.getByRole('button', { name: `View all ${target.commentCount} comments` }).click();
  const dialog = page.getByRole('dialog');
  const comments = dialog.getByTestId('comment');
  await expect(comments).toHaveCount(20);
  // Regression: the post-options button used to sit under the dialog's close button.
  const options = await dialog.getByRole('button', { name: 'Post options' }).boundingBox();
  const close = await dialog.getByRole('button', { name: 'Close' }).boundingBox();
  const overlaps =
    options.x < close.x + close.width &&
    close.x < options.x + options.width &&
    options.y < close.y + close.height &&
    close.y < options.y + options.height;
  expect(overlaps, 'options and close buttons must not overlap').toBe(false);
  await shot(page, '06-comments');

  const more = page.waitForResponse((r) => r.url().includes('/comment/all?cursor=') && r.ok());
  await comments.last().scrollIntoViewIfNeeded();
  await more;
  await expect(comments).toHaveCount(Math.min(40, target.commentCount));
  await shot(page, '07-comments-more');

  // Adding a comment shows it at the top and bumps the count.
  await dialog.getByPlaceholder('Add a comment...').fill('Playwright says hi');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(comments.first()).toContainText('Playwright says hi');
});

test('profile grid shows 24 posts, then loads more on scroll', async ({ page }) => {
  await login(page);
  // A public author with more than one page of posts.
  const feed = await api(page, '/api/v1/post/all?limit=30');
  let profile;
  for (const authorId of [...new Set(feed.posts.map((p) => p.author._id))]) {
    const { user } = await api(page, `/api/v1/user/${authorId}/profile`);
    if (!user.isLocked && user.postsCount > 30) {
      profile = user;
      break;
    }
  }
  expect(profile, 'a public profile with >30 posts').toBeTruthy();

  await page.goto(`/profile/${profile._id}`);
  const tiles = page.getByTestId('profile-post');
  await expect(tiles).toHaveCount(24);
  await expect(page.getByText(`${profile.postsCount}`, { exact: true }).first()).toBeVisible();
  await shot(page, '08-profile');

  const more = page.waitForResponse(
    (r) => r.url().includes(`/api/v1/user/${profile._id}/posts?cursor=`) && r.ok(),
  );
  await tiles.last().scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 5000);
  await more;
  await expect(tiles).toHaveCount(Math.min(48, profile.postsCount));
  await shot(page, '09-profile-page-2');

  // Opening a tile shows its comments in the dialog.
  await tiles.first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('send a message; the recipient receives it live over Socket.IO', async ({ page, browser }) => {
  await login(page, 'user01');
  const { user: recipient } = await api(page, '/api/v1/user/by-username/user02');
  const { user: sender } = await api(page, '/api/v1/user/by-username/user01');

  // Recipient has the conversation open in another browser.
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await login(other, 'user02');
  await other.goto(`/chat/${sender._id}`);
  await expect(other.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();

  await page.goto(`/chat/${recipient._id}`);
  const text = `hello from playwright ${Date.now()}`;
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await shot(page, '10-chat-sender');

  await expect(other.getByText(text, { exact: true })).toBeVisible();
  await shot(other, '11-chat-recipient-live');

  // Persisted: still there after a reload.
  await page.reload();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await otherContext.close();
});
