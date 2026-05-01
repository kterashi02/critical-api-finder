import { useEffect, useState, type FormEvent } from 'react';

type Note = { id: number; text: string };
type Config = { showTimestamps: boolean };

const DEFAULT_CONFIG: Config = { showTimestamps: false };

async function track(event: string) {
  try {
    await fetch('/api/analytics', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event }),
    });
  } catch {
    // analytics is fire-and-forget; never block the user on it
  }
}

export function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch('/api/notes')
      .then((r) => r.json() as Promise<Note[]>)
      .then((data) => {
        setNotes(data);
        setLoaded(true);
      });

    fetch('/api/config')
      .then((r) => (r.ok ? (r.json() as Promise<Config>) : DEFAULT_CONFIG))
      .then(setConfig)
      .catch(() => setConfig(DEFAULT_CONFIG));

    void track('page_view');
  }, []);

  const addNote = async (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: value }),
    });
    if (!res.ok) return;
    const note = (await res.json()) as Note;
    setNotes((prev) => [...prev, note]);
    setText('');
    void track('note_added');
  };

  return (
    <main style={{ fontFamily: 'system-ui', maxWidth: 480, margin: '2rem auto' }}>
      <h1>Notes</h1>
      {config.showTimestamps && <small>timestamps enabled</small>}
      {loaded ? (
        <ul data-testid="notes">
          {notes.map((n) => (
            <li key={n.id}>{n.text}</li>
          ))}
        </ul>
      ) : (
        <p>Loading…</p>
      )}
      <form onSubmit={addNote}>
        <input
          aria-label="New note"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a note"
        />
        <button type="submit">Add</button>
      </form>
    </main>
  );
}
