# Management interview platform: prototype

A student pastes a job description, has a live spoken interview with Gemini, and gets a report that quotes what they said. A college can assign the same interview to a group and compare results.

## Run it

You need Node 22 or later, and Chrome, Edge or Safari.

```
npm install
npm start
```

Open http://localhost:5173. The Gemini key is read from `.env` (see `.env.example`). It stays on the server and is never sent to the browser.

## How the interviewer is kept to the document

| Step | File | What it does |
| --- | --- | --- |
| System prompt | `prompts/interviewer.md` | The role, the only sources allowed, what to ask, and a checklist for every reply |
| Knowledge | `knowledge/product-document.md` | The product document. Edit it and restart to change the rules |
| Retrieval (RAG) | `server/rag.js` | Finds the passages in the document and the job description that answer a candidate's question. Below the cut-off, the interviewer must say it does not have the information |
| Clock | `server/clock.js` | Chooses the next move and protects three minutes for each essential requirement. No AI |
| Gate | `server/live.js` | Discards any speech Gemini produces before the server has allowed a move |
| Output filter | `server/guard.js` | Reads the interviewer's words and cuts off verdicts, personal questions, hiring hints and leaked instructions |
| Quote check | `server/report.js` | Removes any report item whose quote is not in the transcript |

The other prompts are `jd-analyst.md`, `plan-writer.md` and `assessor.md`, all in `prompts/`.

## Models

| Use | Model |
| --- | --- |
| Voice | `gemini-live-1`, then `gemini-3.8-live`, then `gemini-3.1-flash-live-preview` |
| Reports and question plans | `gemini-4-neon`, then `gemini-3.6-flash`, then the Flash-Lite models |
| Reading job descriptions | `gemini-3.5-flash-lite`, then the others |
| Retrieval | `gemini-embedding-2` |

If a model is slow, over quota or busy, the next one starts. Change the lists in `.env`.

## Put it online (Railway)

1. Create a project from the GitHub repo.
2. Add the variables `GEMINI_API_KEY` and `APP_PASSWORD` (at least 12 characters).
3. Attach a volume mounted at `/data`, so interviews and reports survive a deploy.
4. In Settings, Networking, generate a domain.

## Test it

- `npm test` runs the rules, the filters and 100,000 simulated interviews. It uses no API calls.
- `node --env-file=.env test/live-checks.js` checks job description handling and retrieval against the real API.

## Limits of this prototype

- On the free Gemini plan, Google may use what is sent to improve its products. Use a paid plan before real students take part, then update the consent text in `public/room.js`.
- There are no accounts. On your own computer nothing is locked. Online, one shared password opens everything except student invitation links.
- Anyone with the shared password can see every group and result.
- Data is kept in one file, `db.json`, so run a single copy of the server. Nothing is deleted automatically.
- The candidate cannot talk over the interviewer. The microphone opens when the interviewer stops, which avoids echo from speakers.
- The output filter works while audio is playing. A forbidden word can be partly heard before it is cut off.
- Word documents cannot be uploaded. Use PDF or text.
