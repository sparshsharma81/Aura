import mongoose from 'mongoose';
import { z } from 'zod';

import { REPORT_REASONS, REPORT_TARGETS } from '../models/report.model.js';

/**
 * Request schemas for the main write endpoints. Messages match the ones the controllers
 * (and therefore the frontend) already use.
 */
const objectId = (message = 'Invalid id') => z.string().refine((v) => mongoose.isValidObjectId(v), message);
const requiredString = (message) => z.string({ required_error: message, invalid_type_error: message });

export const registerSchema = z.object({
  username: requiredString('Username, email and password are required')
    .trim()
    .min(1, 'Username, email and password are required')
    .max(30, 'Usernames can be at most 30 characters')
    .regex(/^[a-zA-Z0-9._]+$/, 'Usernames can only contain letters, numbers, dots and underscores'),
  email: requiredString('Username, email and password are required')
    .trim()
    .max(254, 'Please enter a valid email address')
    .email('Please enter a valid email address'),
  // bcrypt only uses the first 72 bytes of a password.
  password: requiredString('Username, email and password are required')
    .min(6, 'Password must be at least 6 characters')
    .max(72, 'Password can be at most 72 characters'),
});

export const loginSchema = z.object({
  email: requiredString('Email and password are required')
    .trim()
    .min(1, 'Email and password are required')
    .max(254, 'Incorrect email or password'),
  password: requiredString('Email and password are required')
    .min(1, 'Email and password are required')
    .max(128, 'Incorrect email or password'),
});

const caption = z.string().max(2200, 'Captions can be at most 2200 characters');

// Multipart: fields arrive as strings; files are checked by multer and the controller.
export const newPostSchema = z.object({ caption: caption.optional() }).passthrough();

export const editPostSchema = z.object({
  caption: requiredString('Caption is required').pipe(caption),
});

export const commentSchema = z.object({
  text: requiredString('Comment text is required')
    .trim()
    .min(1, 'Comment text is required')
    .max(500, 'Comments can be at most 500 characters'),
});

export const sendMessageSchema = z
  .object({
    textMessage: z.string().max(2000, 'Messages can be at most 2000 characters').optional(),
    replyToId: objectId('Invalid reply').optional(),
    storyId: objectId('Invalid story').optional(),
    kind: z.enum(['text', 'story_reply', 'story_reaction']).optional(),
  })
  .passthrough();

export const reactSchema = z.object({ emoji: z.string().max(16, 'Unsupported reaction') });

export const editProfileSchema = z
  .object({
    bio: z.string().max(300, 'Bio can be at most 300 characters').optional(),
    gender: z.enum(['male', 'female', '']).optional(),
    isPrivate: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  })
  .passthrough();

export const followSchema = z
  .object({
    code: z
      .union([z.string().max(16), z.number().int().nonnegative()])
      .transform(String)
      .optional(),
  })
  .passthrough();

export const followCodeSchema = z.object({
  code: z.union([z.string().max(16), z.number().int().nonnegative()]).transform(String),
});

export const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS, { errorMap: () => ({ message: 'Invalid report target' }) }),
  targetId: objectId('Invalid report target'),
  reason: z.enum(REPORT_REASONS, { errorMap: () => ({ message: 'Please choose a reason' }) }),
  details: z.string().max(500).optional(),
});

// WebAuthn payloads come from the browser API; @simplewebauthn validates their contents, we only
// make sure they are objects with the expected shape before they reach it.
const webauthnResponse = z.object({ id: z.string().min(1).max(1024) }).passthrough();

export const passkeyRegisterSchema = z.object({
  response: webauthnResponse,
  name: z.string().trim().max(60).optional(),
});

export const passkeyLoginSchema = z.object({ response: webauthnResponse });
