import express from 'express';

import { getExploreImages } from '../controllers/explore.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import requireUnlock from '../middlewares/requireUnlock.js';

const router = express.Router();

router.get('/', isAuthenticated, requireUnlock('explore'), getExploreImages);

export default router;
