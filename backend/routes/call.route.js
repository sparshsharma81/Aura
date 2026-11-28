import express from 'express';

import { getIceServers } from '../controllers/call.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';

const router = express.Router();

router.get('/ice-servers', isAuthenticated, getIceServers);

export default router;
