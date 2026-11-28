import express from 'express';

import { getNotifications, getUnreadCount, markAllRead } from '../controllers/notification.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';

const router = express.Router();

router.use(isAuthenticated);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.post('/read', markAllRead);

export default router;
