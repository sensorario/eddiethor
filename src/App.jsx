import { useState, useRef, useEffect, useCallback } from 'react'
import './App.css'

const STATUS_LABELS = {
  pending:   'In attesa',
  accepted:  'Accettata',
  discarded: 'Scartata',
  archived:  'Archiviata',
}

const BLOCK_TYPES = [
  { type: 'heading',   label: 'Titolo' },
  { type: 'paragraph', label: 'Paragrafo' },
  { type: 'quote',     label: 'Citazione' },
  { type: 'code',      label: 'Codice' },
  { type: 'divider',   label: 'Divisore' },
]

let _key = 0
const nextKey = () => ++_key

// Add a stable React key to each block (separate from server `id`)
const normalizeNote = note => ({
  ...note,
  blocks: note.blocks.map(b => ({ ...b, _key: nextKey() })),
})

// ── API helper ────────────────────────────────────────────
function useApi(user) {
  return useCallback((path, options = {}) => {
    const headers = { 'Content-Type': 'application/json' }
    if (user) headers['x-user-id'] = String(user.id)
    return fetch(`/api${path}`, {
      ...options,
      headers,
      body: options.body != null ? JSON.stringify(options.body) : undefined,
    }).then(async r => {
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`)
      return data
    })
  }, [user])
}

// ── Login ─────────────────────────────────────────────────
function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)

  const submit = async e => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Errore')
      onLogin(data)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <h1 className="login-logo">EddieThor</h1>
        <p className="login-sub">Accedi per continuare</p>
        <label className="login-field">
          <span>Utente</span>
          <input
            value={username}
            onChange={e => setUsername(e.target.value)}
            placeholder="autore / revisore"
            autoFocus
          />
        </label>
        <label className="login-field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="••••••"
          />
        </label>
        {error && <p className="login-error">{error}</p>}
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Accesso…' : 'Accedi'}
        </button>
      </form>
    </div>
  )
}

// ── AutoTextarea ──────────────────────────────────────────
function AutoTextarea({ className, value, onChange, placeholder, onFocus }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [value])
  return (
    <textarea
      ref={ref}
      className={className}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      onFocus={onFocus}
      rows={1}
    />
  )
}

// ── Block (author, editable) ──────────────────────────────
function Block({ block, onChange, onDelete, onReviewNoteAction }) {
  if (block.type === 'divider') {
    return (
      <div className="block block-divider">
        <hr />
        <button className="block-delete" onClick={onDelete} title="Rimuovi">×</button>
      </div>
    )
  }
  const placeholders = {
    heading:   'Titolo…',
    paragraph: 'Scrivi qui…',
    quote:     'Citazione…',
    code:      'Codice…',
  }
  const visibleNotes = (block.reviewNotes ?? []).filter(n => n.status !== 'archived')
  return (
    <div className={`block block-${block.type}`}>
      <div className="block-row">
        <AutoTextarea
          className="block-input"
          value={block.content}
          onChange={e => onChange({ ...block, content: e.target.value })}
          placeholder={placeholders[block.type]}
        />
        <button className="block-delete" onClick={onDelete} title="Rimuovi">×</button>
      </div>
      {visibleNotes.length > 0 && (
        <div className="block-review-notes">
          {visibleNotes.map(rn => (
            <div key={rn.id} className={`rp-item rp-item-${rn.status}`}>
              <span className={`rp-status rp-status-${rn.status}`}>{STATUS_LABELS[rn.status]}</span>
              <span className="rp-content">{rn.content}</span>
              <div className="rp-actions">
                {rn.status !== 'accepted'  && (
                  <button className="rp-btn rp-btn-accept"   onClick={() => onReviewNoteAction(rn.id, 'accepted')}>✓ Accetta</button>
                )}
                {rn.status !== 'discarded' && (
                  <button className="rp-btn rp-btn-discard"  onClick={() => onReviewNoteAction(rn.id, 'discarded')}>✗ Scarta</button>
                )}
                <button className="rp-btn rp-btn-archive" onClick={() => onReviewNoteAction(rn.id, 'archived')}>Archivia</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── ReviewBlock (reviewer, read-only + add note) ──────────
function ReviewBlock({ block, api }) {
  const [notes, setNotes]   = useState(
    (block.reviewNotes ?? []).filter(n => n.status !== 'archived')
  )
  const [draft, setDraft]   = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    if (!draft.trim()) return
    setSaving(true)
    try {
      const rn = await api(`/blocks/${block.id}/review-notes`, {
        method: 'POST',
        body: { content: draft },
      })
      setNotes(prev => [...prev, rn])
      setDraft('')
    } finally {
      setSaving(false)
    }
  }

  if (block.type === 'divider') {
    return <div className="rblock rblock-divider"><hr /></div>
  }

  const contentClass = `rblock-content rblock-content-${block.type}`
  return (
    <div className={`rblock rblock-${block.type}`}>
      <div className={contentClass}>
        {block.content || <em className="rblock-empty">Blocco vuoto</em>}
      </div>
      <div className="rblock-notes">
        {notes.map(n => (
          <div key={n.id} className="review-note-item">
            <span className="review-note-bubble">{n.content}</span>
            <span className={`rn-badge rn-badge-${n.status}`}>
              {STATUS_LABELS[n.status]}
            </span>
          </div>
        ))}
        <div className="review-note-row">
          <input
            className="review-note-input"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="Aggiungi una nota di revisione…"
            onKeyDown={e => e.key === 'Enter' && submit()}
          />
          <button
            className="btn-add-review-note"
            onClick={submit}
            disabled={saving || !draft.trim()}
          >
            {saving ? '…' : 'Aggiungi'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Reviewer note view ────────────────────────────────────
function ReviewerNoteView({ note, api }) {
  if (!note) {
    return (
      <main className="editor editor-empty">
        <p>Seleziona una nota da revisionare.</p>
      </main>
    )
  }
  return (
    <main className="editor">
      <div className="editor-content">
        <h1 className="review-note-title">{note.title || 'Nota senza titolo'}</h1>
        <div className="blocks">
          {note.blocks.length === 0
            ? <div className="empty-hint">Nessun blocco in questa nota.</div>
            : note.blocks.map(block => (
                <ReviewBlock key={block._key} block={block} api={api} />
              ))
          }
        </div>
      </div>
    </main>
  )
}

// ── Author editor ─────────────────────────────────────────
function Editor({ note, onUpdateNote, onRequestReview, onReviewNoteAction, saving }) {
  if (!note) {
    return (
      <main className="editor editor-empty">
        <p>Seleziona una nota o creane una nuova.</p>
      </main>
    )
  }

  const addBlock = type => {
    onUpdateNote({
      ...note,
      blocks: [...note.blocks, { _key: nextKey(), id: null, type, content: '' }],
    })
  }
  const updateBlock = updated => {
    onUpdateNote({ ...note, blocks: note.blocks.map(b => b._key === updated._key ? updated : b) })
  }
  const deleteBlock = _key => {
    onUpdateNote({ ...note, blocks: note.blocks.filter(b => b._key !== _key) })
  }

  return (
    <main className="editor">
      <div className="editor-toolbar">
        {BLOCK_TYPES.map(({ type, label }) => (
          <button key={type} className="btn-block" onClick={() => addBlock(type)}>
            + {label}
          </button>
        ))}
        <div className="toolbar-spacer" />
        {saving && <span className="saving-badge">Salvataggio…</span>}
        {note.review_requested
          ? <span className="badge-review">Revisione richiesta</span>
          : <button className="btn-request-review" onClick={() => onRequestReview(note.id)}>
              Richiedi revisione
            </button>
        }
      </div>
      <div className="editor-content">
        <input
          className="note-title-input"
          value={note.title}
          onChange={e => onUpdateNote({ ...note, title: e.target.value })}
          placeholder="Titolo nota…"
        />
        <div className="blocks">
          {note.blocks.length === 0
            ? <div className="empty-hint">Usa i pulsanti in alto per aggiungere un blocco.</div>
            : note.blocks.map(block => (
                <Block
                  key={block._key}
                  block={block}
                  onChange={updateBlock}
                  onDelete={() => deleteBlock(block._key)}
                  onReviewNoteAction={onReviewNoteAction}
                />
              ))
          }
        </div>
      </div>
    </main>
  )
}

// ── Sidebar ───────────────────────────────────────────────
function Sidebar({ notes, selectedId, onSelect, onCreate, isAuthor }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <h2>{isAuthor ? 'Le mie note' : 'Note in revisione'}</h2>
        {isAuthor && <button className="btn-new" onClick={onCreate}>+ Nuova nota</button>}
      </div>
      <ul className="notes-list">
        {notes.length === 0 && (
          <li className="notes-empty">
            {isAuthor ? 'Nessuna nota. Creane una!' : 'Nessuna nota in revisione.'}
          </li>
        )}
        {notes.map(note => (
          <li
            key={note.id}
            className={`note-item${selectedId === note.id ? ' active' : ''}`}
            onClick={() => onSelect(note.id)}
          >
            <span className="note-dot" />
            <span className="note-item-title">{note.title || 'Nota senza titolo'}</span>
            {note.review_requested
              ? <span className="note-review-dot" title="Revisione richiesta" />
              : null
            }
          </li>
        ))}
      </ul>
    </aside>
  )
}

// ── App root ──────────────────────────────────────────────
export default function App() {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('et_user')) } catch { return null }
  })
  const [notes, setNotes]       = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [saving, setSaving]     = useState(false)
  const saveTimer               = useRef(null)
  const api                     = useApi(user)

  const logout = () => {
    localStorage.removeItem('et_user')
    setUser(null)
    setNotes([])
    setSelectedId(null)
  }

  const handleLogin = userData => {
    localStorage.setItem('et_user', JSON.stringify(userData))
    setUser(userData)
  }

  useEffect(() => {
    if (!user) return
    api('/notes').then(ns => setNotes(ns.map(normalizeNote))).catch(console.error)
  }, [user, api])

  const createNote = async () => {
    const note = await api('/notes', { method: 'POST', body: { title: '' } })
    const normalized = normalizeNote(note)
    setNotes(prev => [normalized, ...prev])
    setSelectedId(normalized.id)
  }

  const updateNote = updated => {
    setNotes(prev => prev.map(n => n.id === updated.id ? updated : n))
    clearTimeout(saveTimer.current)
    setSaving(true)
    saveTimer.current = setTimeout(async () => {
      try {
        const saved = await api(`/notes/${updated.id}`, { method: 'PUT', body: updated })
        // Update IDs and reviewNotes from server, keep _keys and current content
        setNotes(prev => prev.map(n => {
          if (n.id !== saved.id) return n
          return {
            ...n,
            blocks: n.blocks.map((b, i) => ({
              ...b,
              id:          saved.blocks[i]?.id          ?? b.id,
              reviewNotes: saved.blocks[i]?.reviewNotes ?? b.reviewNotes ?? [],
            })),
          }
        }))
      } catch (e) {
        console.error(e)
      } finally {
        setSaving(false)
      }
    }, 600)
  }

  const requestReview = async noteId => {
    await api(`/notes/${noteId}/request-review`, { method: 'POST' })
    setNotes(prev => prev.map(n => n.id === noteId ? { ...n, review_requested: 1 } : n))
  }

  const handleReviewNoteAction = async (reviewNoteId, status) => {
    await api(`/review-notes/${reviewNoteId}`, { method: 'PATCH', body: { status } })
    setNotes(prev => prev.map(note => ({
      ...note,
      blocks: note.blocks.map(block => ({
        ...block,
        reviewNotes: (block.reviewNotes ?? []).map(rn =>
          rn.id === reviewNoteId ? { ...rn, status } : rn
        ),
      })),
    })))
  }

  const selectNote = async id => {
    setSelectedId(id)
    try {
      const fresh = await api(`/notes/${id}`)
      setNotes(prev => prev.map(n => n.id === id ? normalizeNote(fresh) : n))
    } catch (e) {
      console.error(e)
    }
  }

  const selectedNote = notes.find(n => n.id === selectedId) ?? null

  if (!user) return <Login onLogin={handleLogin} />

  return (
    <div className="app">
      <header className="topbar">
        <span className="topbar-logo">EddieThor</span>
        <div className="topbar-right">
          <span className="topbar-user">
            {user.username} · {user.role === 'author' ? 'Autore' : 'Revisore'}
          </span>
          <button className="btn-logout" onClick={logout}>Esci</button>
        </div>
      </header>
      <div className="layout">
        <Sidebar
          notes={notes}
          selectedId={selectedId}
          onSelect={selectNote}
          onCreate={createNote}
          isAuthor={user.role === 'author'}
        />
        {user.role === 'author'
          ? <Editor
              note={selectedNote}
              onUpdateNote={updateNote}
              onRequestReview={requestReview}
              onReviewNoteAction={handleReviewNoteAction}
              saving={saving}
            />
          : <ReviewerNoteView note={selectedNote} api={api} />
        }
      </div>
    </div>
  )
}