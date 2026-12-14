import { expect, test } from '@playwright/test';

import { login, shot } from './helpers.js';

/**
 * Fingerprint / passkey login, using Chromium's virtual authenticator: a software device that
 * behaves like a laptop's fingerprint reader (resident key, user verification, always "touched").
 */
const addFingerprintSensor = async (page) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
};

test.describe('passkey (fingerprint) login', () => {
  test('add a passkey in settings, then sign in with it (no email or password)', async ({ page }) => {
    await addFingerprintSensor(page);
    await login(page, 'user03');

    await page.goto('/account/edit');
    const settings = page.getByTestId('passkey-settings');
    await expect(settings).toBeVisible();
    await settings.getByRole('button', { name: 'Add this device' }).click();
    await expect(settings.getByText(/added/)).toBeVisible();
    await shot(page, '12-passkey-settings');

    // Sign out (drop the session cookie) and come back with the fingerprint only.
    await page.context().clearCookies();
    await page.goto('/login');
    await expect(page.getByText(/session has expired/)).toBeHidden({ timeout: 15_000 });
    await shot(page, '13-login-with-fingerprint');
    await page.getByTestId('passkey-login').click();
    await expect(page).toHaveURL(/\/$/);

    // The session really works: a protected endpoint answers and shows the passkey was used.
    const res = await page.request.get('/api/v1/user/passkeys');
    expect(res.ok()).toBeTruthy();
    const { passkeys } = await res.json();
    expect(passkeys).toHaveLength(1);
    expect(passkeys[0].lastUsedAt).not.toBeNull();

    // Removing the passkey makes that device useless for sign-in.
    await page.goto('/account/edit');
    await page.getByRole('button', { name: /^Remove / }).click();
    await expect(page.getByTestId('passkey-settings').getByText(/added/)).toHaveCount(0);
    await page.context().clearCookies();
    await page.goto('/login');
    await page.getByTestId('passkey-login').click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('API rejects passkey requests without a valid challenge, origin or credential', async ({
    request,
    baseURL,
  }) => {
    const origin = { Origin: baseURL };

    // Unknown site origin: no options are handed out.
    const foreign = await request.post('/api/v1/user/passkeys/login/options', {
      headers: { Origin: 'https://evil.example' },
    });
    expect(foreign.status()).toBe(400);

    // Verifying without first asking for a challenge.
    const noChallenge = await request.post('/api/v1/user/passkeys/login/verify', {
      headers: origin,
      data: { response: { id: 'abc' } },
    });
    expect(noChallenge.status()).toBe(400);

    // A challenge exists, but the credential is unknown to us.
    const opts = await request.post('/api/v1/user/passkeys/login/options', { headers: origin });
    expect(opts.ok()).toBeTruthy();
    const unknown = await request.post('/api/v1/user/passkeys/login/verify', {
      headers: origin,
      data: { response: { id: 'does-not-exist' } },
    });
    expect(unknown.status()).toBe(401);

    // Malformed payloads never reach the WebAuthn library.
    const malformed = await request.post('/api/v1/user/passkeys/login/verify', {
      headers: origin,
      data: { response: { id: { $gt: '' } } },
    });
    expect(malformed.status()).toBe(400);

    // Managing passkeys needs a session.
    expect((await request.get('/api/v1/user/passkeys')).status()).toBe(401);
    expect((await request.post('/api/v1/user/passkeys/register/options', { headers: origin })).status()).toBe(
      401,
    );
  });
});
