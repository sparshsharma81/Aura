import express from 'express';

import {
  createReport,
  getBlockedAndMuted,
  getMyRole,
  listReports,
  resolveReport,
  toggleBlock,
  toggleMute,
} from '../controllers/safety.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import validate from '../middlewares/validate.js';
import { reportSchema } from '../validation/schemas.js';
import validateObjectId from '../middlewares/validateObjectId.js';

const router = express.Router();

router.use(isAuthenticated);

router.get('/me', getMyRole);
router.get('/blocked', getBlockedAndMuted);
router.post('/block/:id', validateObjectId, toggleBlock);
router.post('/mute/:id', validateObjectId, toggleMute);
router.post('/reports', validate({ body: reportSchema }), createReport);
router.get('/reports', listReports);
router.post('/reports/:id/resolve', validateObjectId, resolveReport);

export default router;
