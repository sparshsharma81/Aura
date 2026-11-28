import mongoose from 'mongoose';

/** Rejects requests whose `:id` route parameter is not a valid MongoDB ObjectId. */
const validateObjectId = (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid id' });
  }
  return next();
};

export default validateObjectId;
