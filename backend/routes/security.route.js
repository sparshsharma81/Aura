import express from 'express';

import { getExploreCode, lockSecurity, verifySecurityCode } from '../controllers/security.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';

const router = express.Router();

router.use(isAuthenticated);

router.post('/verify', verifySecurityCode);
router.post('/lock', lockSecurity);
router.get('/explore-code', getExploreCode);

export default router;
