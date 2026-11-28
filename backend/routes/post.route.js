import express from 'express';

import {
  addComment,
  addNewPost,
  bookmarkPost,
  deletePost,
  dislikePost,
  editPost,
  getAllPosts,
  getCommentsOfPost,
  getPost,
  getPostsByTag,
  getUserPost,
  likePost,
} from '../controllers/post.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import { mediaUpload } from '../middlewares/multer.js';
import validateObjectId from '../middlewares/validateObjectId.js';

const router = express.Router();

router.use(isAuthenticated);

router.post(
  '/addpost',
  mediaUpload.fields([
    { name: 'media', maxCount: 10 },
    { name: 'image', maxCount: 1 },
  ]),
  addNewPost,
);
router.get('/all', getAllPosts);
router.get('/userpost/all', getUserPost);
router.get('/tag/:tag', getPostsByTag);
router.get('/:id/like', validateObjectId, likePost);
router.get('/:id/dislike', validateObjectId, dislikePost);
router.post('/:id/comment', validateObjectId, addComment);
router.get('/:id/comment/all', validateObjectId, getCommentsOfPost);
router.post('/:id/comment/all', validateObjectId, getCommentsOfPost); // kept for backward compatibility
router.get('/:id/bookmark', validateObjectId, bookmarkPost);
router.delete('/delete/:id', validateObjectId, deletePost);
router.get('/:id', validateObjectId, getPost);
router.patch('/:id', validateObjectId, editPost);

export default router;
