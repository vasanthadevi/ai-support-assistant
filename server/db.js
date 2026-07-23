import pg from 'pg'

// A pool reuses a small set of connections instead of opening one per query.
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

// Create the schema on startup if it isn't there yet. Two tables with a
// one-to-many relationship: a conversation has many messages.
// ON DELETE CASCADE means deleting a conversation deletes its messages too.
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
  `)
  console.log('db ready: conversations + messages tables')
}
