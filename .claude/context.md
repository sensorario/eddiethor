# EddieThor – Contesto progetto

## Stack
- React (Vite) + Express + SQLite
- `src/App.jsx` – tutta la UI in un solo file
- `server.js` – API REST
- Auth via header `x-user-id`; due ruoli: **author** e **reviewer**

## Entità principali
- **Note** (`/api/notes`) – create dall'autore; hanno un titolo e una lista di blocchi
- **Block** – tipo: heading | paragraph | quote | code | divider; ogni blocco può avere `reviewNotes`
- **ReviewNote** (`/api/review-notes/:id`) – commenti del revisore su un blocco; stati: `pending` → `accepted` | `discarded` → `archived`

## Componenti chiave

| Componente | Ruolo | Note |
|---|---|---|
| `Login` | form accesso | – |
| `Sidebar` | lista note | mostra dot se `review_requested` |
| `Editor` | autore: modifica nota | ogni blocco mostra inline le sue note di revisione |
| `ReviewBlock` | revisore: blocco read-only + aggiungi nota | badge stato visibile per tutti gli stati (incluso `pending`) |
| `ReviewerNoteView` | revisore: nota completa | lista di `ReviewBlock` |

## Regole UI consolidate
- **Note non archiviate sempre visibili** per entrambi i ruoli:
  - Autore: ogni `Block` mostra inline (sotto al testo) le proprie `reviewNotes` non-archived; usa `.block-review-notes` con bordo arancio
  - Revisore: `ReviewBlock` mostra il badge di stato per ogni nota non-archived (incluso `pending` = "In attesa")
- `STATUS_LABELS` = `{ pending:'In attesa', accepted:'Accettata', discarded:'Scartata', archived:'Archiviata' }`

## API rilevanti
- `GET /api/notes` – lista note (filtrata per ruolo dal server)
- `GET /api/notes/:id` – nota con blocchi e reviewNotes
- `PUT /api/notes/:id` – salva nota (autosave 600ms)
- `POST /api/notes/:id/request-review` – richiedi revisione
- `POST /api/blocks/:id/review-notes` – aggiungi nota di revisione
- `PATCH /api/review-notes/:id` – cambia stato (`{ status }`)

## Convenzioni codice
- Ogni blocco ha un `_key` React (incrementale, non persiste) separato dall'`id` server
- `normalizeNote()` aggiunge `_key` a ogni blocco al caricamento
- `useApi(user)` restituisce un helper fetch che inietta `x-user-id`