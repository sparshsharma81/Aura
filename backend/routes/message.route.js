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
import validateObjectId from '../middlewares/validateObjectId.js';

const router = express.Router();

router.use(isAuthenticated);

const validateMessageId = (req, res, next) => {
  req.params.id = req.params.messageId;
  return validateObjectId(req, res, next);
};

router.get('/conversations', getConversations);
// Accepts JSON, or multipart when a photo is attached.
router.post('/send/:id', validateObjectId, upload.single('image'), sendMessage);
router.get('/all/:id', validateObjectId, getMessage);
router.post('/seen/:id', validateObjectId, markMessagesSeen);
router.post('/:messageId/react', validateMessageId, reactToMessage);

export default router;
