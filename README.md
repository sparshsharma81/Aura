<div align="center">

<img src="frontend/public/Aura.png" alt="Aura logo" width="96" />

# Aura

**A full-stack social media platform with photo sharing and real-time messaging.**

[![CI](https://github.com/sparshsharma81/Aura/actions/workflows/ci.yml/badge.svg)](https://github.com/sparshsharma81/Aura/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%208-47A248?logo=mongodb&logoColor=white)](https://mongoosejs.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socket.io)](https://socket.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[Live demo](https://aura-xgeu.onrender.com) · [Documentation](docs/README.md) · [Report a bug](https://github.com/sparshsharma81/Aura/issues)

<img src="docs/assets/media/aura-demo.gif" alt="Aura demo" width="720" />

</div>

---

## Overview

Aura is an Instagram-inspired social network built on the MERN stack. Users can share photos,
like, comment on and bookmark posts, follow each other, keep their account private, and chat
one-to-one in real time with live notifications and online presence.

## Features

| Area              | What you get                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Accounts**      | Sign up / log in with JWT sessions in `httpOnly` cookies, protected routes, profile editing (bio, gender, avatar)   |
| **Posts**         | Image upload (auto-resized with Sharp, stored on Cloudinary), captions, a chronological feed, delete your own posts |
| **Engagement**    | Likes, comments with a profanity filter, bookmarks (saved tab on your profile)                                      |
| **Social graph**  | Follow / unfollow, followers & following lists, suggested users, username search                                    |
| **Privacy**       | Private accounts: their posts appear in the feed only for followers; following one requires the security code       |
| **Messaging**     | One-to-one chat delivered instantly over Socket.IO, online indicators, message notifications                        |
| **Notifications** | Real-time toasts for likes, comments and new followers                                                              |
| **Stories**       | 24-hour photo stories with seen rings, auto-advancing viewer and viewer list                                        |
| **Explore**       | A gallery from the public [nekos.best](https://nekos.best) API, unlocked with the security code                     |
| **Moderation**    | An optional admin account can delete any post or remove a user and all of their data (transactional)                |

## Tech stack

**Frontend:** React 19, Vite, Redux Toolkit + redux-persist, React Router, Tailwind CSS 4, Radix UI / shadcn/ui, Axios, Socket.IO client

**Backend:** Node.js 20+, Express 5, MongoDB with Mongoose, Socket.IO, JSON Web Tokens, bcrypt, Multer, Sharp, Cloudinary, Helmet, express-rate-limit

**Tooling:** ESLint, Prettier, GitHub Actions CI

## Architecture

<p align="center">
  <img src="docs/diagrams/high-level-architecture.png" alt="High-level architecture" width="720" />
</p>

In production a single Node.js process serves the REST API (`/api/v1/*`), the Socket.IO
endpoint, and the built React app. More diagrams (database design, component tree, sequence
diagrams) are in [docs/](docs/README.md).

## Getting started

### Prerequisites

- Node.js **20+**
- A MongoDB database ([MongoDB Atlas](https://www.mongodb.com/atlas) free tier works)
- A [Cloudinary](https://cloudinary.com/) account for image storage

### 1. Clone and install

```bash
git clone https://github.com/sparshsharma81/Aura.git
cd Aura
npm install
npm install --prefix frontend
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

| Variable                | Required | Description                                                                            |
| ----------------------- | :------: | -------------------------------------------------------------------------------------- |
| `MONGO_URL`             |    ✅    | MongoDB connection string                                                              |
| `JWT_SECRET`            |    ✅    | Secret used to sign session tokens (long random string)                                |
| `CLOUDINARY_CLOUD_NAME` |    ✅    | Cloudinary cloud name                                                                  |
| `CLOUDINARY_API_KEY`    |    ✅    | Cloudinary API key                                                                     |
| `CLOUDINARY_API_SECRET` |    ✅    | Cloudinary API secret                                                                  |
| `PORT`                  |          | Server port (default `5000`)                                                           |
| `NODE_ENV`              |          | `development` or `production`                                                          |
| `JWT_EXPIRES_IN`        |          | Session length (default `1d`)                                                          |
| `ACCESS_CODE`           |          | Security code for the Explore page and following private accounts (disabled if empty)  |
| `ADMIN_USER_ID`         |          | User id with moderation rights                                                         |
| `CLIENT_URLS`           |          | Extra allowed CORS origins, comma-separated (only if the frontend is hosted elsewhere) |

The frontend reads `VITE_API_URL` and `VITE_ADMIN_USER_ID` (see [`frontend/.env.example`](frontend/.env.example)).
Neither is needed for local development.

The server validates its configuration at startup and exits with a clear message if a required variable is missing.

### 3. Run in development

```bash
npm run dev          # API + sockets on http://localhost:5000 (auto-reload)
npm run dev:client   # React app on http://localhost:5173
```

### 4. Build for production

```bash
npm run build        # installs dependencies and builds the frontend into frontend/dist
NODE_ENV=production npm start
```

The app is then served at `http://localhost:5000`.

## Scripts

| Command                           | Description                                             |
| --------------------------------- | ------------------------------------------------------- |
| `npm run dev`                     | Start the backend with nodemon                          |
| `npm run dev:client`              | Start the Vite dev server                               |
| `npm start`                       | Start the backend (serves `frontend/dist` if it exists) |
| `npm run build`                   | Install all dependencies and build the frontend         |
| `npm run lint`                    | Lint backend and frontend                               |
| `npm run format` / `format:check` | Format / check formatting with Prettier                 |

## Deployment (Render)

1. Create a **Web Service** from this repository.
2. **Build command:** `npm run build`. **Start command:** `npm start`.
3. Add the environment variables above and set `NODE_ENV=production`.
4. Optionally set `VITE_ADMIN_USER_ID` (it is embedded into the frontend at build time).
5. Set `ACCESS_CODE` to enable the Explore page and following private accounts.

Health check endpoint: `GET /api/health`.

## Project structure

```
Aura/
├── backend/
│   ├── app.js              # Express app: security middleware, routes, static frontend
│   ├── index.js            # Entry point: HTTP server, Socket.IO, DB, graceful shutdown
│   ├── config/env.js       # Environment loading & validation
│   ├── controllers/        # Route handlers (user, post, message)
│   ├── middlewares/        # Auth, uploads, rate limiting, validation, error handling
│   ├── models/             # Mongoose schemas
│   ├── routes/             # Express routers
│   ├── socket/socket.js    # Authenticated Socket.IO server & presence
│   └── utils/              # DB connection, Cloudinary upload, moderation, errors
├── frontend/
│   ├── public/             # Static assets
│   └── src/
│       ├── components/     # Pages and UI (components/ui = shadcn primitives)
│       ├── hooks/          # Data-fetching & real-time hooks
│       ├── lib/            # Config and helpers
│       └── redux/          # Store and slices
├── docs/                   # API reference, diagrams, notes, presentations
└── .github/workflows/      # CI
```

## API

All endpoints are prefixed with `/api/v1` and, except register/login/logout, require the session cookie.
See the **[full API reference](docs/api.md)** and the **[real-time events](docs/realtime.md)**.

## Security

Passwords are hashed with bcrypt, sessions are `httpOnly` cookies, and Socket.IO connections are
authenticated. The API sends Helmet security headers, is rate-limited, validates ids, and only
accepts image uploads. See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

Distributed under the [MIT License](LICENSE).

## Author

**Sparsh Sharma**: [@sparshsharma81](https://github.com/sparshsharma81)
