import { createContext } from 'react';

/** Error codes returned by the backend when the security code is involved. */
export const ACCESS_ERRORS = Object.freeze({
  REQUIRED: 'ACCESS_CODE_REQUIRED',
  INVALID: 'ACCESS_CODE_INVALID',
  LOCKED: 'ACCESS_CODE_LOCKED',
  NOT_CONFIGURED: 'ACCESS_CODE_NOT_CONFIGURED',
});

/** True when the request failed because a (correct) security code is needed. */
export const needsSecurityCode = (error) =>
  [ACCESS_ERRORS.REQUIRED, ACCESS_ERRORS.INVALID].includes(error?.response?.data?.code);

/**
 * Context value: `promptSecurityCode({ title, description, confirmLabel, submit })`.
 * `submit(code)` is called with what the user typed; if it throws, the error is
 * shown in the dialog and the user can retry. Resolves with submit's result, or
 * `null` if the user cancelled.
 */
export const SecurityCodeContext = createContext(null);
