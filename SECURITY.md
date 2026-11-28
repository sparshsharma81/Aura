# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Instead, contact the
maintainer privately through [GitHub](https://github.com/sparshsharma81) with:

- a description of the issue and its impact,
- steps to reproduce or a proof of concept,
- any suggested fix.

You can expect an acknowledgement within a few days. Once a fix is released, you are
welcome to disclose the issue publicly.

## Security measures in place

- Passwords hashed with bcrypt; sessions are signed JWTs in `httpOnly` cookies.
- Socket.IO connections are authenticated with the same session cookie.
- `helmet` security headers with a Content Security Policy.
- Rate limiting on the API, with stricter limits on login and registration.
- Image-only uploads with a 10 MB size limit; ObjectId validation on route params.
- The Explore page and following private accounts require a server-verified security code
  (constant-time comparison, 5 attempts per 15 minutes).
- Search input is escaped before being used in database regex queries.
