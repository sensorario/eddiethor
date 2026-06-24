import express from 'express'
import Database from 'better-sqlite3'
import cors from 'cors'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const db = new Database(join(__dirname, 'eddiethor.db'))

db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT    UNIQUE NOT NULL,
    password TEXT    NOT NULL,
    role     TEXT    NOT NULL CHECK(role IN ('author','reviewer'))
  );
  CREATE TABLE IF NOT EXISTS notes (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    title            TEXT    NOT NULL DEFAULT '',
    author_id        INTEGER NOT NULL REFERENCES users(id),
    review_requested INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS blocks (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id  INTEGER NOT NULL REFERENCES notes(id),
    type     TEXT    NOT NULL,
    content  TEXT    NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS review_notes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id    INTEGER NOT NULL REFERENCES blocks(id),
    reviewer_id INTEGER NOT NULL REFERENCES users(id),
    content     TEXT    NOT NULL DEFAULT ''
  );
`)

// Migration: add status column if DB already existed without it
const rnCols = db.prepare('PRAGMA table_info(review_notes)').all().map(c => c.name)
if (!rnCols.includes('status')) {
  db.exec(`ALTER TABLE review_notes ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'`)
}

db.prepare('INSERT OR IGNORE INTO users (username, password, role) VALUES (?,?,?)').run('autore',   'autore',   'author')
db.prepare('INSERT OR IGNORE INTO users (username, password, role) VALUES (?,?,?)').run('revisore', 'revisore', 'reviewer')

const app = express()
app.use(express.json())
app.use(cors())

function auth(req, res, next) {
  const id = parseInt(req.headers['x-user-id'])
  if (!id) return res.status(401).json({ error: 'Non autenticato' })
  const user = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id)
  if (!user) return res.status(401).json({ error: 'Utente non trovato' })
  req.user = user
  next()
}

function getFullNote(noteId) {
  const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId)
  if (!note) return null
  const blocks = db.prepare('SELECT * FROM blocks WHERE note_id = ? ORDER BY position').all(noteId)
  return {
    ...note,
    blocks: blocks.map(b => ({
      ...b,
      reviewNotes: db.prepare('SELECT * FROM review_notes WHERE block_id = ?').all(b.id),
    })),
  }
}

app.post('/api/login', (req, res) => {
  const { username, password } = req.body ?? {}
  if (!username || !password) return res.status(400).json({ error: 'Credenziali mancanti' })
  const user = db.prepare('SELECT id, username, role FROM users WHERE username = ? AND password = ?').get(username, password)
  if (!user) return res.status(401).json({ error: 'Credenziali non valide' })
  res.json(user)
})

app.get('/api/notes', auth, (req, res) => {
  const rows = req.user.role === 'author'
    ? db.prepare('SELECT id FROM notes WHERE author_id = ? ORDER BY id DESC').all(req.user.id)
    : db.prepare('SELECT id FROM notes WHERE review_requested = 1 ORDER BY id DESC').all()
  res.json(rows.map(r => getFullNote(r.id)))
})

app.get('/api/notes/:id', auth, (req, res) => {
  const note = getFullNote(parseInt(req.params.id))
  if (!note) return res.status(404).json({ error: 'Nota non trovata' })
  if (req.user.role === 'author' && note.author_id !== req.user.id)
    return res.status(403).json({ error: 'Forbidden' })
  if (req.user.role === 'reviewer' && !note.review_requested)
    return res.status(403).json({ error: 'Forbidden' })
  res.json(note)
})

app.post('/api/notes', auth, (req, res) => {
  if (req.user.role !== 'author') return res.status(403).json({ error: 'Forbidden' })
  const { title = '' } = req.body ?? {}
  const noteId = db.prepare('INSERT INTO notes (title, author_id) VALUES (?,?)').run(title, req.user.id).lastInsertRowid
  res.json(getFullNote(noteId))
})

app.put('/api/notes/:id', auth, (req, res) => {
  if (req.user.role !== 'author') return res.status(403).json({ error: 'Forbidden' })
  const noteId = parseInt(req.params.id)
  const note = db.prepare('SELECT id FROM notes WHERE id = ? AND author_id = ?').get(noteId, req.user.id)
  if (!note) return res.status(404).json({ error: 'Nota non trovata' })

  const { title = '', blocks = [] } = req.body ?? {}
  db.prepare('UPDATE notes SET title = ? WHERE id = ?').run(title, noteId)

  const existingIds = new Set(
    db.prepare('SELECT id FROM blocks WHERE note_id = ?').all(noteId).map(b => b.id)
  )
  const sentIds = new Set(blocks.filter(b => b.id).map(b => b.id))

  for (const id of existingIds) {
    if (!sentIds.has(id)) {
      db.prepare('DELETE FROM review_notes WHERE block_id = ?').run(id)
      db.prepare('DELETE FROM blocks WHERE id = ?').run(id)
    }
  }

  blocks.forEach((b, i) => {
    if (b.id && existingIds.has(b.id)) {
      db.prepare('UPDATE blocks SET type = ?, content = ?, position = ? WHERE id = ?').run(b.type, b.content, i, b.id)
    } else {
      db.prepare('INSERT INTO blocks (note_id, type, content, position) VALUES (?,?,?,?)').run(noteId, b.type, b.content, i)
    }
  })

  res.json(getFullNote(noteId))
})

app.post('/api/notes/:id/request-review', auth, (req, res) => {
  if (req.user.role !== 'author') return res.status(403).json({ error: 'Forbidden' })
  const result = db.prepare('UPDATE notes SET review_requested = 1 WHERE id = ? AND author_id = ?')
    .run(parseInt(req.params.id), req.user.id)
  if (result.changes === 0) return res.status(404).json({ error: 'Nota non trovata' })
  res.json({ ok: true })
})

app.post('/api/notes/:id/cancel-review', auth, (req, res) => {
  if (req.user.role !== 'author') return res.status(403).json({ error: 'Forbidden' })
  db.prepare('UPDATE notes SET review_requested = 0 WHERE id = ? AND author_id = ?')
    .run(parseInt(req.params.id), req.user.id)
  res.json({ ok: true })
})

app.post('/api/blocks/:blockId/review-notes', auth, (req, res) => {
  if (req.user.role !== 'reviewer') return res.status(403).json({ error: 'Forbidden' })
  const { content = '' } = req.body ?? {}
  if (!content.trim()) return res.status(400).json({ error: 'La nota non può essere vuota' })
  const id = db.prepare('INSERT INTO review_notes (block_id, reviewer_id, content) VALUES (?,?,?)')
    .run(parseInt(req.params.blockId), req.user.id, content).lastInsertRowid
  res.json(db.prepare('SELECT * FROM review_notes WHERE id = ?').get(id))
})

app.patch('/api/review-notes/:id', auth, (req, res) => {
  if (req.user.role !== 'author') return res.status(403).json({ error: 'Forbidden' })
  const { status } = req.body ?? {}
  if (!['accepted', 'discarded', 'archived'].includes(status))
    return res.status(400).json({ error: 'Status non valido' })
  const result = db.prepare('UPDATE review_notes SET status = ? WHERE id = ?')
    .run(status, parseInt(req.params.id))
  if (result.changes === 0) return res.status(404).json({ error: 'Nota non trovata' })
  res.json(db.prepare('SELECT * FROM review_notes WHERE id = ?').get(parseInt(req.params.id)))
})

app.listen(3001, () => console.log('API → http://localhost:3001'))