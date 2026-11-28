import express from 'express';

import {
  createStory,
  deleteStory,
  getStoryFeed,
  getStoryViewers,
  viewStory,
} from '../controllers/story.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import upload from '../middlewares/multer.js';
import validateObjectId from '../middlewares/validateObjectId.js';

const router = express.Router();

router.use(isAuthenticated);

router.get('/feed', getStoryFeed);
router.post('/', upload.single('image'), createStory);
router.post('/:id/view', validateObjectId, viewStory);
router.get('/:id/viewers', validateObjectId, getStoryViewers);
router.delete('/:id', validateObjectId, deleteStory);

export default router;
