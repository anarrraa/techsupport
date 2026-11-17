// Vercel entry: this one function serves /api; vercel.json serves the built frontend and rewrites /api/* here.
import { assertExposure, authConfig } from '../src/backend/auth.ts';
import { createApp } from '../src/backend/server.ts';

// A public URL without login never starts (prd-hosting-auth.md).
const auth = authConfig();
assertExposure('0.0.0.0', auth);

export default createApp(undefined, undefined, undefined, auth);
