import express from 'express';

import { getExploreImage, getExploreImages } from '../controllers/explore.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import requireUnlock from '../middlewares/requireUnlock.js';

const router = express.Router();

router.get('/', isAuthenticated, requireUnlock('explore'), getExploreImages);
// Images are gated too: only users who unlocked Explore can load them.
router.get('/image/:id', isAuthenticated, requireUnlock('explore'), getExploreImage);

export default router;
