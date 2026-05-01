import { serve } from '@hono/node-server';
import { Hono } from 'hono';

type Note = { id: number; text: string };

const app = new Hono();

let nextId = 3;
const notes: Note[] = [
  { id: 1, text: 'Read the README' },
  { id: 2, text: 'Try the example' },
];

// Critical: list is required to render the page.
app.get('/api/notes', (c) => c.json(notes));

// Critical: creating a note is the core action of the CUJ.
app.post('/api/notes', async (c) => {
  const body = await c.req.json<{ text?: unknown }>();
  if (typeof body.text !== 'string' || !body.text.trim()) {
    return c.json({ error: 'text required' }, 400);
  }
  const note: Note = { id: nextId++, text: body.text.trim() };
  notes.push(note);
  return c.json(note, 201);
});

// Non-critical: feature flags. Client falls back to defaults on failure.
app.get('/api/config', (c) => c.json({ showTimestamps: false }));

// Non-critical: analytics. Fire-and-forget, errors are swallowed by the client.
app.post('/api/analytics', async (c) => {
  await c.req.json().catch(() => null);
  return c.json({ ok: true });
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, ({ port }) => {
  console.log(`server: http://localhost:${port}`);
});
