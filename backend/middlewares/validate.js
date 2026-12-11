import { ZodError } from 'zod';

/**
 * Validates and normalizes `req.body` / `req.params` / `req.query` with zod schemas.
 * Invalid input gets a 400 in the API's usual shape: { success: false, message, errors }.
 * Parsed values replace the originals, so controllers only ever see strings where strings are
 * expected (no `{ "$gt": "" }` objects reaching MongoDB queries).
 */
const validate = (schemas) => (req, res, next) => {
  try {
    if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
    if (schemas.params) Object.assign(req.params, schemas.params.parse(req.params));
    // req.query is a getter in Express 5: validate it but leave the object in place.
    if (schemas.query) schemas.query.parse(req.query);
    return next();
  } catch (error) {
    if (!(error instanceof ZodError)) return next(error);
    const errors = error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
    return res.status(400).json({ success: false, message: errors[0].message, errors });
  }
};

export default validate;
