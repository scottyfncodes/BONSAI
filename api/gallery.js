// The gallery's server is written in server/ and shares the game's own rules
// from src/, so it is bundled by `npm run build` before Vercel picks it up here.
export { GET, POST } from '../build-api/index.js';
