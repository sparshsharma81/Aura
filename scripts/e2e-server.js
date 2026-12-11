/**
 * Playwright webServer: builds the frontend for production, re-seeds the e2e database and starts
 * the backend (which serves the build). Environment comes from playwright.config.js.
 */
import { execSync, spawn } from 'node:child_process';

const run = (command, env = process.env) => execSync(command, { stdio: 'inherit', env });

// The backend runs with NODE_ENV=development (plain-HTTP cookies), but Vite must build for
// production: with NODE_ENV=development it emits a dev bundle that calls http://localhost:5000.
run('npm run build --prefix frontend', { ...process.env, NODE_ENV: 'production' });
run('node scripts/seed.js');

const server = spawn(process.execPath, ['backend/index.js'], { stdio: 'inherit', env: process.env });
const stop = () => server.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('exit', stop);
server.on('exit', (code) => process.exit(code ?? 0));
