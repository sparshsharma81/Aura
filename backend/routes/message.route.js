import express from 'express';

import {
  getConversations,
  getMessage,
  markMessagesSeen,
  reactToMessage,
  sendMessage,
} from '../controllers/message.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import upload from '../middlewares/multer.js';
import { messageLimiter } from '../middlewares/rateLimit.js';
import validate from '../middlewares/validate.js';
import validateObjectId from '../middlewares/validateObjectId.js';
import { reactSchema, sendMessageSchema } from '../validation/schemas.js';

const router = express.Router();

router.use(isAuthenticated);

const validateMessageId = (req, res, next) => {
  req.params.id = req.params.messageId;
  return validateObjectId(req, res, next);
};

router.get('/conversations', getConversations);
// Accepts JSON, or multipart when a photo is attached.
router.post(
  '/send/:id',
  validateObjectId,
  messageLimiter,
  upload.single('image'),
  validate({ body: sendMessageSchema }),
  sendMessage,
);
router.get('/all/:id', validateObjectId, getMessage);
router.post('/seen/:id', validateObjectId, markMessagesSeen);
router.post('/:messageId/react', validateMessageId, validate({ body: reactSchema }), reactToMessage);

export default router;
