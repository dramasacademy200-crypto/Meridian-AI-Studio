import express, { type Express } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { ensureSeedWorkspace, getDb } from './db';
import { registerRoutes } from './routes';

export function createMeridianApp(db: DatabaseSync): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  registerRoutes(app, db);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

let initPromise: Promise<{ app: Express; db: DatabaseSync }> | null = null;

export async function getInitializedApp(): Promise<{ app: Express; db: DatabaseSync }> {
  if (!initPromise) {
    initPromise = (async () => {
      const db = getDb();
      await ensureSeedWorkspace(db);
      const app = createMeridianApp(db);
      return { app, db };
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
