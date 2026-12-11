/**
 * Seeds a LOCAL MongoDB with realistic, deterministic test data for benchmarks.
 *
 *   MONGO_URL="mongodb://localhost:27018/aura_bench?replicaSet=rs0&directConnection=true" node scripts/seed.js
 *
 * Creates 50 users (5 private), a follow graph, 5,000 posts with a skewed author
 * distribution, likes and comments (log-uniform: most posts have a few, some have many).
 * The target database is DROPPED first, so the script refuses any non-localhost URL.
 * Every user's password is "Password123!" (see SEED_PASSWORD).
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

import { Comment } from '../backend/models/comment.model.js';
import { Post } from '../backend/models/post.model.js';
import { User } from '../backend/models/user.model.js';

export const SEED_PASSWORD = 'Password123!';

const USERS = Number(process.env.SEED_USERS) || 50;
const POSTS = Number(process.env.SEED_POSTS) || 5000;
const PRIVATE_USERS = 5;
const MAX_COMMENTS_PER_POST = 120;
const DAYS = 180;

const url = process.env.MONGO_URL;
if (!url) {
  console.error('[seed] Set MONGO_URL to a local database, e.g. mongodb://localhost:27018/aura_bench');
  process.exit(1);
}
const host = new URL(url.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;
if (!['localhost', '127.0.0.1', '::1', 'mongo'].includes(host)) {
  console.error(
    `[seed] Refusing to seed "${host}": the database is dropped first, so only localhost is allowed.`,
  );
  process.exit(1);
}

// Deterministic PRNG (mulberry32) so every run produces the same data set.
let state = Number(process.env.SEED) || 42;
const rand = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const sample = (list, n) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
};
/** Log-uniform integer in [0, max): many small values, a long tail of large ones. */
const logUniform = (max) => Math.floor(Math.exp(rand() * Math.log(max + 1))) - 1;

const WORDS =
  'sunset coffee weekend trip city beach mountain friends dinner music concert gym run coding project design art photo travel food sky night morning launch team book movie'.split(
    ' ',
  );
const TAGS = [
  'travel',
  'food',
  'fitness',
  'photography',
  'tech',
  'music',
  'art',
  'nature',
  'coding',
  'weekend',
];
const COMMENTS = [
  'Love this!',
  'Amazing shot 🔥',
  'Where is this?',
  'So good',
  'This is incredible, need to go there soon',
  'Haha classic',
  'Great work on this one',
  '😍😍',
  'Totally agree',
  'Can you share the recipe?',
];
// SEED_LOCAL_IMAGES=1 (e2e tests): use images served by the frontend so screenshots show real pictures.
// Off by default so benchmark payloads stay identical to the recorded runs.
const LOCAL_IMAGES = ['/Aura.png', '/Aura1.png', '/aur3.png', '/profile.jpeg'];
const IMAGE = (i) =>
  process.env.SEED_LOCAL_IMAGES === '1'
    ? LOCAL_IMAGES[i % LOCAL_IMAGES.length]
    : `https://res.cloudinary.com/demo/image/upload/v1/samples/seed-${i % 40}.jpg`;
const AVATAR = (i) =>
  process.env.SEED_LOCAL_IMAGES === '1'
    ? '/profile.jpeg'
    : `https://res.cloudinary.com/demo/image/upload/v1/avatars/a-${i % 20}.jpg`;

const sentence = (min, max) => Array.from({ length: randInt(min, max) }, () => pick(WORDS)).join(' ');

const run = async () => {
  await mongoose.connect(url);
  console.info(`[seed] Connected to ${host}/${mongoose.connection.name}; dropping database`);
  await mongoose.connection.dropDatabase();
  await Promise.all([User.syncIndexes(), Post.syncIndexes(), Comment.syncIndexes()]);

  const now = Date.now();
  const password = await bcrypt.hash(SEED_PASSWORD, 10);

  // Users
  const users = Array.from({ length: USERS }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return {
      _id: new mongoose.Types.ObjectId(),
      username: `user${n}`,
      email: `user${n}@example.test`,
      password,
      profilePicture: AVATAR(i),
      bio: sentence(3, 10),
      gender: i % 2 ? 'female' : 'male',
      isPrivate: i >= USERS - PRIVATE_USERS,
      followers: [],
      following: [],
      posts: [],
      bookmarks: [],
      createdAt: new Date(now - (DAYS + 30) * 864e5),
      updatedAt: new Date(now - (DAYS + 30) * 864e5),
    };
  });
  const ids = users.map((u) => u._id);

  // Follow graph: each user follows 10–30 others.
  for (const user of users) {
    const others = ids.filter((id) => id !== user._id);
    for (const target of sample(others, randInt(10, 30))) {
      user.following.push(target);
      users.find((u) => u._id === target).followers.push(user._id);
    }
  }

  // Posts: skewed author distribution (a few prolific posters), spread over the last DAYS days.
  const weights = users.map((_, i) => 1 / (i + 1) ** 0.8);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const shuffledAuthors = sample(users, users.length);
  const pickAuthor = () => {
    let r = rand() * totalWeight;
    for (let i = 0; i < weights.length; i += 1) {
      r -= weights[i];
      if (r <= 0) return shuffledAuthors[i];
    }
    return shuffledAuthors[0];
  };

  const posts = [];
  const comments = [];
  for (let i = 0; i < POSTS; i += 1) {
    const author = pickAuthor();
    const createdAt = new Date(now - rand() * DAYS * 864e5);
    const tags = sample(TAGS, randInt(0, 3));
    const caption = `${sentence(4, 20)}${tags.length ? ' ' : ''}${tags.map((t) => `#${t}`).join(' ')}`;
    const mediaCount = rand() < 0.2 ? randInt(2, 4) : 1;
    const media = Array.from({ length: mediaCount }, (_, m) => ({ type: 'image', url: IMAGE(i + m) }));
    const post = {
      _id: new mongoose.Types.ObjectId(),
      caption,
      image: media[0].url,
      media,
      hashtags: tags,
      author: author._id,
      likes: sample(ids, Math.min(logUniform(USERS), USERS)),
      comments: [],
      editedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
    const commentCount = logUniform(MAX_COMMENTS_PER_POST);
    for (let c = 0; c < commentCount; c += 1) {
      const at = new Date(createdAt.getTime() + rand() * Math.max(now - createdAt.getTime(), 1));
      const comment = {
        _id: new mongoose.Types.ObjectId(),
        text: pick(COMMENTS),
        author: pick(ids),
        post: post._id,
        createdAt: at,
        updatedAt: at,
      };
      comments.push(comment);
      post.comments.push(comment._id);
    }
    author.posts.push(post._id);
    posts.push(post);
  }

  // A few bookmarks per user.
  for (const user of users) user.bookmarks = sample(posts, randInt(0, 15)).map((p) => p._id);

  const insert = async (Model, docs) => {
    for (let i = 0; i < docs.length; i += 5000) {
      await Model.collection.insertMany(docs.slice(i, i + 5000), { ordered: false });
    }
  };
  await insert(User, users);
  await insert(Post, posts);
  await insert(Comment, comments);

  const follows = users.reduce((n, u) => n + u.following.length, 0);
  const likes = posts.reduce((n, p) => n + p.likes.length, 0);
  console.info(
    `[seed] Inserted ${users.length} users, ${posts.length} posts, ${comments.length} comments, ${likes} likes, ${follows} follows`,
  );
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('[seed] Failed:', error);
  await mongoose.disconnect();
  process.exit(1);
});
