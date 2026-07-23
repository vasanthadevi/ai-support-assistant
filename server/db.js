import pg from 'pg'

// A pool reuses a small set of connections instead of opening one per query.
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

// A tiny knowledge base for a fictional note-taking app, "Nimbus".
// In Project 2 we'll replace this keyword search with real vector search.
const SEED_DOCS = [
  {
    title: 'Resetting your password',
    content:
      'To reset your Nimbus password, go to the login page and click "Forgot password". Enter your email and we send a reset link that is valid for 30 minutes. If it expires, request a new one.',
  },
  {
    title: 'Plans and pricing',
    content:
      'Nimbus has three plans: Free (up to 100 notes), Pro at $8/month (unlimited notes, offline mode, version history), and Team at $12/user/month (shared workspaces and admin controls). You can change plans anytime from Settings > Billing.',
  },
  {
    title: 'Exporting your notes',
    content:
      'You can export notes as Markdown, PDF, or plain text. Open a note, click the "..." menu, and choose Export. To export everything at once, go to Settings > Data > Export all, which produces a single .zip download.',
  },
  {
    title: 'Offline mode',
    content:
      'Offline mode is available on the Pro and Team plans. When enabled, notes sync to your device and remain editable without internet. Changes sync automatically when you reconnect. Enable it in Settings > Sync.',
  },
  {
    title: 'Sharing and collaboration',
    content:
      'Share a note by clicking Share and entering an email or generating a link. You can grant view-only or edit access. Real-time collaboration (multiple editors at once) requires a Team plan.',
  },
  {
    title: 'Supported platforms',
    content:
      'Nimbus runs on the web, macOS, Windows, iOS, and Android. There is no Linux desktop app yet, but the web app works in any modern browser on Linux.',
  },
  {
    title: 'Your data and privacy',
    content:
      'Your notes are encrypted in transit and at rest. Nimbus never sells your data. You can permanently delete your account and all associated notes from Settings > Account > Delete account; this cannot be undone.',
  },
  {
    title: 'Keyboard shortcuts',
    content:
      'Common shortcuts: Cmd/Ctrl+N creates a new note, Cmd/Ctrl+K opens quick search, Cmd/Ctrl+B bolds text, and Cmd/Ctrl+Shift+L toggles the sidebar. A full list is under Help > Keyboard shortcuts.',
  },
]

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id          SERIAL PRIMARY KEY,
      title       TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS messages (
      id               SERIAL PRIMARY KEY,
      conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role             TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content          TEXT NOT NULL,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS messages_conversation_id_idx
      ON messages (conversation_id, created_at);

    CREATE TABLE IF NOT EXISTS docs (
      id       SERIAL PRIMARY KEY,
      title    TEXT NOT NULL,
      content  TEXT NOT NULL
    );
  `)

  // Seed the docs table once, if it's empty.
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM docs')
  if (rows[0].n === 0) {
    for (const doc of SEED_DOCS) {
      await pool.query('INSERT INTO docs (title, content) VALUES ($1, $2)', [
        doc.title,
        doc.content,
      ])
    }
    console.log(`seeded ${SEED_DOCS.length} docs`)
  }

  console.log('db ready: conversations + messages + docs tables')
}

// Full-text search over the docs. Returns the top matches with a relevance
// score. websearch_to_tsquery understands natural phrasing ("how to export").
export async function searchDocs(query, limit = 3) {
  const { rows } = await pool.query(
    `SELECT id, title, content,
            ts_rank(to_tsvector('english', title || ' ' || content),
                    websearch_to_tsquery('english', $1)) AS rank
       FROM docs
      WHERE to_tsvector('english', title || ' ' || content)
            @@ websearch_to_tsquery('english', $1)
      ORDER BY rank DESC
      LIMIT $2`,
    [query, limit],
  )
  return rows
}
