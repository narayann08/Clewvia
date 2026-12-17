# clewvia-agent

Answers questions about one analysed repository by looking things up in its
dependency map. It's a LangSmith Managed Deep Agent and its own project: the app
doesn't import it, and it doesn't import the app.

The app does the graph work. Each of the seven tools asks it one question over
HTTP and hands the model the answer unchanged.

## Run it

```bash
npm install
npm run dev
```

It listens on `http://127.0.0.1:2024`. `npm run dev` does what `mda dev` does,
which doesn't start on Windows: it looks for `npx.exe`, and Node ships `npx.cmd`.

### `.env`

```
CLEWVIA_URL=http://localhost:3000
GOOGLE_API_KEY=
LANGSMITH_API_KEY=
```

`GOOGLE_API_KEY` is the app's `GEMINI_API_KEY`. Google counts the daily limit per
model: this one is shared with the app's role labelling, not with Explain. One
question here takes several model calls.

## What it needs from the app

Each run needs `accessToken` in its `context`: a signed credential naming the one
analysis it may read. A run without one stops before the model is called. The
tools send it as a bearer token. The app asks the database for one per question,
and it lasts five minutes.

| Tool                  | Request                                                                      |
| --------------------- | ---------------------------------------------------------------------------- |
| `summarise_repository` | `GET /api/agent/summary`                                                     |
| `find_files`          | `GET /api/agent/files?text=`                                                 |
| `list_files_by_role`  | `GET /api/agent/roles?role=`                                                 |
| `get_neighbours`      | `GET /api/agent/neighbours?path=`                                            |
| `walk_imports`        | `GET /api/agent/reach?path=&direction=` (`dependents` or `dependencies`) |
| `list_routes`         | `GET /api/agent/routes`                                                      |
| `pull_request_reach`  | `GET /api/agent/pull-request?number=` (the app asks GitHub, with its token)   |

Answers are JSON. A 400 or 404 in JSON reaches the model, so it can try another
path or role. Anything else that isn't a success counts as a failed lookup.
