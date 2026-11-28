# Contributing to Aura

Thanks for your interest in improving Aura! This guide covers the basics.

## Development setup

1. Install Node.js 20+ (`nvm use` picks up the version in `.nvmrc`).
2. Install dependencies: `npm install && npm install --prefix frontend`
3. Copy `.env.example` to `.env` and fill in your MongoDB and Cloudinary credentials.
4. Run the backend (`npm run dev`) and the frontend (`npm run dev:client`) in two terminals.

## Before opening a pull request

```bash
npm run format   # format code with Prettier
npm run lint     # ESLint for backend + frontend
npm run build --prefix frontend
```

CI runs the same checks on every pull request.

## Conventions

- **Branches:** `feature/<short-name>`, `fix/<short-name>`, `chore/<short-name>`.
- **Commits:** use [Conventional Commits](https://www.conventionalcommits.org/), e.g. `feat(chat): show typing indicator`.
- **API responses** use the shape `{ success: boolean, message?: string, ...data }`.
- **Backend errors:** let async handlers throw; the central error handler in
  `backend/middlewares/errorHandler.js` formats the response.
- Never commit secrets. `.env` files are git-ignored.

## Reporting bugs

Open an issue with steps to reproduce, the expected result, and what happened instead.
For security issues, see [SECURITY.md](SECURITY.md).
