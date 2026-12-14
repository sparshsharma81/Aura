import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import jwt from 'jsonwebtoken';

import config from '../config/env.js';
import { Passkey } from '../models/passkey.model.js';
import { User } from '../models/user.model.js';
import { baseCookieOptions } from '../utils/cookies.js';
import { startSession } from '../utils/session.js';

const CHALLENGE_COOKIE = 'aura_webauthn';
const CHALLENGE_TTL_SECONDS = 5 * 60;
const MAX_PASSKEYS_PER_USER = 10;

const fail = (res, status, message) => res.status(status).json({ success: false, message });

/**
 * Resolves the relying party for this request. The request's Origin must be one we allow. The
 * rpID is the configured domain, else that origin's hostname. With a configured domain, a proxy or
 * tunnel may rewrite the Origin header, so the browser's own origin (checked inside the signed
 * response) is matched against every allowed origin on that domain instead.
 */
export const resolveRelyingParty = (req) => {
  const origin = req.get('origin');
  const allowed = [...config.corsOrigins, ...config.webauthn.extraOrigins];
  if (!origin || !allowed.includes(origin)) return null;

  const pinned = config.webauthn.rpId;
  if (!pinned) return { origin, rpID: new URL(origin).hostname };
  const onDomain = allowed.filter((o) => {
    const { hostname } = new URL(o);
    return hostname === pinned || hostname.endsWith(`.${pinned}`);
  });
  return { origin: onDomain, rpID: pinned };
};

/** The challenge travels in a short-lived signed cookie, so no server-side state is needed. */
const setChallenge = (res, payload) => {
  const token = jwt.sign(payload, config.jwtSecret, { expiresIn: CHALLENGE_TTL_SECONDS });
  res.cookie(CHALLENGE_COOKIE, token, { ...baseCookieOptions, maxAge: CHALLENGE_TTL_SECONDS * 1000 });
};

const takeChallenge = (req, res, purpose) => {
  const token = req.cookies?.[CHALLENGE_COOKIE];
  res.clearCookie(CHALLENGE_COOKIE, baseCookieOptions); // single use
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return payload.purpose === purpose ? payload : null;
  } catch {
    return null;
  }
};

const describe = (passkey) => ({
  id: passkey._id,
  name: passkey.name,
  createdAt: passkey.createdAt,
  lastUsedAt: passkey.lastUsedAt ?? null,
  backedUp: passkey.backedUp,
});

/** POST /user/passkeys/register/options (signed in) */
export const registrationOptions = async (req, res) => {
  const rp = resolveRelyingParty(req);
  if (!rp) return fail(res, 400, 'Passkeys are not available from this address');

  const user = await User.findById(req.id).select('username email');
  if (!user) return fail(res, 404, 'User not found');

  const existing = await Passkey.find({ user: user._id }).select('credentialId transports');
  if (existing.length >= MAX_PASSKEYS_PER_USER) {
    return fail(res, 400, `You can register at most ${MAX_PASSKEYS_PER_USER} passkeys`);
  }

  const options = await generateRegistrationOptions({
    rpName: config.webauthn.rpName,
    rpID: rp.rpID,
    userName: user.email,
    userDisplayName: user.username,
    userID: new TextEncoder().encode(String(user._id)),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    // Discoverable credential + required user verification = "sign in with your fingerprint", no email needed.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });

  setChallenge(res, { purpose: 'register', challenge: options.challenge, userId: String(user._id) });
  return res.json({ success: true, options });
};

/** POST /user/passkeys/register/verify (signed in) */
export const verifyRegistration = async (req, res) => {
  const rp = resolveRelyingParty(req);
  const saved = takeChallenge(req, res, 'register');
  if (!rp || !saved || saved.userId !== String(req.id)) {
    return fail(res, 400, 'Passkey setup expired. Please try again.');
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge: saved.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    });
  } catch (error) {
    req.log?.warn({ err: error }, 'passkey registration rejected');
    return fail(res, 400, 'Could not verify this passkey');
  }
  if (!verification.verified) return fail(res, 400, 'Could not verify this passkey');

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const passkey = await Passkey.create({
    user: req.id,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? [],
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    name: req.body.name || 'This device',
  });

  return res.status(201).json({ success: true, message: 'Passkey added', passkey: describe(passkey) });
};

/** GET /user/passkeys (signed in) */
export const listPasskeys = async (req, res) => {
  const passkeys = await Passkey.find({ user: req.id }).sort({ createdAt: -1 });
  return res.json({ success: true, passkeys: passkeys.map(describe) });
};

/** DELETE /user/passkeys/:id (signed in) */
export const removePasskey = async (req, res) => {
  const removed = await Passkey.findOneAndDelete({ _id: req.params.id, user: req.id });
  if (!removed) return fail(res, 404, 'Passkey not found');
  return res.json({ success: true, message: 'Passkey removed' });
};

/** POST /user/passkeys/login/options (public): no email needed, the device offers its passkeys. */
export const authenticationOptions = async (req, res) => {
  const rp = resolveRelyingParty(req);
  if (!rp) return fail(res, 400, 'Passkeys are not available from this address');

  const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: 'required' });
  setChallenge(res, { purpose: 'login', challenge: options.challenge });
  return res.json({ success: true, options });
};

/** POST /user/passkeys/login/verify (public) */
export const verifyAuthentication = async (req, res) => {
  const rp = resolveRelyingParty(req);
  const saved = takeChallenge(req, res, 'login');
  if (!rp || !saved) return fail(res, 400, 'Sign-in expired. Please try again.');

  const credentialId = req.body.response.id;
  const passkey = await Passkey.findOne({ credentialId });
  // Same message for unknown credentials and failed verification: nothing to enumerate.
  if (!passkey) return fail(res, 401, 'This passkey is not registered');

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: req.body.response,
      expectedChallenge: saved.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports,
      },
    });
  } catch (error) {
    req.log?.warn({ err: error }, 'passkey sign-in rejected');
    return fail(res, 401, 'Passkey sign-in failed');
  }
  if (!verification.verified) return fail(res, 401, 'Passkey sign-in failed');

  passkey.counter = verification.authenticationInfo.newCounter;
  passkey.lastUsedAt = new Date();
  await passkey.save();

  const user = await User.findById(passkey.user);
  if (!user) return fail(res, 401, 'Passkey sign-in failed');
  return startSession(res, user);
};
