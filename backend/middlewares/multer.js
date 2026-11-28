import multer from 'multer';
import { badRequest } from '../utils/httpError.js';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/** In-memory upload handler that only accepts image files. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 1 },
  fileFilter: (req, file, callback) => {
    if (file.mimetype?.startsWith('image/')) return callback(null, true);
    return callback(badRequest('Only image uploads are allowed'));
  },
});

/** Post uploads: up to 10 photos, or videos (MP4/WebM/MOV), each at most 50 MB. */
export const MAX_IMAGE_BYTES = MAX_FILE_SIZE_BYTES;
export const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, callback) => {
    if (file.mimetype?.startsWith('image/') || file.mimetype?.startsWith('video/'))
      return callback(null, true);
    return callback(badRequest('Only photos and videos can be uploaded'));
  },
});

export default upload;
