import { neon } from "@neondatabase/serverless";
import { createApp } from "../server/app.js";

const url = process.env.DATABASE_URL;
const sql = url ? neon(url) : null;

const app = createApp({
  db: (text, params = []) => sql!.query(text, params) as Promise<any[]>,
  env: {
    clientId: sql ? process.env.GITHUB_CLIENT_ID : undefined,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    sessionSecret: process.env.SESSION_SECRET,
  },
  fetch,
});

export default { fetch: app };
