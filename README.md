# 🌊 FloatChat

**AI-powered marine intelligence platform**: live ocean conditions on a 3D globe, an AI chat that flies the camera, AI route briefings, a 170-year hurricane replay, a maritime threat sandbox and a species-survival simulator.

**Live demo:** [float-chat-kohl.vercel.app](https://float-chat-kohl.vercel.app)

![FloatChat landing page](docs/screenshots/landing.jpg)

---

## Features

| Module | Route | What it does |
|---|---|---|
| **Live Ops** | `/live-ops` | 3D globe of sea-surface temperature and wave height (live Open-Meteo stations plus a simulated float field). Switch TEMP / PSU / DOXY / WAVES layers, click a point for a *Sentinel* AI hazard scan, and chat with the AI ("fly to the Great Barrier Reef", "zoom out"). **Route Planner:** click two points to get distance, ETA, fuel, live sea state at origin/midpoint/destination, AI risk breakdown and rejected alternatives. Export the session as a PDF mission report. |
| **War Room** | `/war-room` | *Historical:* replay any Atlantic hurricane season 1851–2024 (NOAA HURDAT2) with a scrubbable timeline, season stats, storm lifecycle analysis and an AI tactical SITREP. *Hypothetical:* inject a hurricane, Somali piracy, a Suez blockage or an Arctic freeze and watch the impact on a simulated fleet. |
| **Situation Room** | `/situation-room` | Drop ships, storms, piracy and sanction zones on the globe. A conflict engine (haversine distances) detects ships inside threat zones, scores global risk, and the NEXUS AI writes a strategic SITREP. |
| **Marine Bio** | `/ecology` | Search any species: AI profile plus up to 500 real occurrence records from OBIS on a globe. Pick a sighting and simulate 2030 / 2050 / 2100 conditions, extra warming, fishing and pollution to estimate survival chance. |

| War Room: historical replay | War Room: scenario injection |
|---|---|
| ![War Room historical](docs/screenshots/war-room-historical.jpg) | ![War Room scenario](docs/screenshots/war-room-scenario.jpg) |

### Data sources

| Data | Source | Notes |
|---|---|---|
| Sea-surface temperature, waves | [Open-Meteo Marine API](https://open-meteo.com/en/docs/marine-weather-api) | Live, free, no key. Points on land fall back to a labelled estimate. |
| Wind speed | [Open-Meteo Forecast API](https://open-meteo.com/en/docs) | Live |
| Hurricane tracks | NOAA HURDAT2 (pre-processed into `public/hurricanes.json`) | 1851–2024 |
| Species sightings | [OBIS](https://obis.org) | Real occurrence records |
| Place search | OpenStreetMap Nominatim | Rate-limited to 1 req/s |
| Text generation | [OpenRouter](https://openrouter.ai), `openrouter/free` by default, with automatic fallback | Route briefings, SITREPs, species profiles, chat |

> **Honesty notes:** salinity/oxygen values and the commercial fleet are **simulated** and labelled as such in the UI. All AI text can be wrong; FloatChat is a demo, not a navigation tool.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| 3D | three.js via `react-globe.gl` |
| Backend | FastAPI, Pydantic v2, httpx (async) |
| AI | OpenRouter (OpenAI-compatible SDK) |
| Hosting | Vercel (frontend), Render (backend) |
| CI | GitHub Actions: pytest, ESLint, `tsc`, `next build` |

---

## Project structure

```
FloatChat/
├── floatchat-Backend/              FastAPI service
│   ├── main.py                     Entry point (uvicorn main:app)
│   ├── app/
│   │   ├── main.py                 App factory, CORS, routers
│   │   ├── config.py               Settings from environment variables
│   │   ├── llm.py                  OpenRouter client + JSON extraction helpers
│   │   ├── schemas.py              Pydantic request/response models
│   │   ├── services/               geo (haversine, geocoding), marine (Open-Meteo), obis
│   │   └── routers/                chat, navigation, intel, species, system
│   ├── tests/test_api.py           Offline tests (LLM + HTTP mocked)
│   └── requirements.txt
│
├── floatchat-frontend/             Next.js app
│   ├── src/app/                    Routes: / , /live-ops, /war-room, /situation-room, /ecology
│   ├── src/components/             GlobeViz, TacticalGlobe, SpeciesGlobe, ChatConsole, …
│   ├── src/hooks/                  useHurricanePlayback, useAIAnalyst
│   ├── src/lib/                    api.ts (fetch client), geo.ts, landMask.ts
│   ├── src/context/                NexusContext (Situation Room state)
│   └── public/                     hurricanes.json, globe textures
│
└── .github/workflows/ci.yml
```

---

## Running locally

**Prerequisites:** Node.js ≥ 20.9, Python ≥ 3.10, an [OpenRouter API key](https://openrouter.ai/keys) (the default free models need no credits).

### 1. Backend

```bash
cd floatchat-Backend
python -m venv venv
source venv/bin/activate            # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                # then put your OPENROUTER_API_KEY in .env
uvicorn main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

### 2. Frontend

```bash
cd floatchat-frontend
npm install
cp .env.example .env.local          # NEXT_PUBLIC_API_URL=http://localhost:8000
npm run dev
```

Open http://localhost:3000.

### Checks

```bash
cd floatchat-Backend && pip install pytest && python -m pytest -q     # 15 offline tests
cd floatchat-frontend && npm run lint && npm run typecheck && npm run build
```

---

## Environment variables

**Backend** (`floatchat-Backend/.env`, or Render → Environment)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `OPENROUTER_API_KEY` | ✅ | | Key for all AI features |
| `LLM_MODEL` | | `openrouter/free` | Primary model. The default is OpenRouter's Free Models Router, which picks a currently working free model |
| `LLM_FALLBACK_MODELS` | | `openrouter/free` | Comma-separated models tried in order if the primary errors, is rate-limited or returns nothing |
| `ALLOWED_ORIGINS` | | `http://localhost:3000,https://float-chat-kohl.vercel.app` | Comma-separated CORS origins (`*` = any) |
| `SITE_URL` | | `http://localhost:3000` | Sent to OpenRouter as `HTTP-Referer` |
| `OPENAI_BASE_URL` | | `https://openrouter.ai/api/v1` | Any OpenAI-compatible endpoint |

**Frontend** (`floatchat-frontend/.env.local`, or Vercel → Environment Variables)

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend URL, e.g. `https://<your-service>.onrender.com` |

---

## Deployment

- **Frontend (Vercel):** import the repo, set **Root Directory** to `floatchat-frontend`, add `NEXT_PUBLIC_API_URL`.
- **Backend (Render):** new Web Service, **Root Directory** `floatchat-Backend`, build `pip install -r requirements.txt`, start `uvicorn main:app --host 0.0.0.0 --port $PORT`, add `OPENROUTER_API_KEY` (and `ALLOWED_ORIGINS` if your frontend URL differs).

> ⚠️ **Free-tier cold starts:** Render's free plan sleeps after 15 minutes idle. The header's **API** indicator shows *WAKING UP* while it boots (30–60 s); the frontend pings `/health` automatically and AI calls show a friendly retry message instead of hanging.

---

## API reference

All endpoints are JSON. Full interactive docs at `/docs`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness + whether an LLM key is configured |
| `GET` | `/api-status` | Reachability of OBIS and Open-Meteo |
| `POST` | `/chat` | `{message, history?, mission?, camera?}` → `{reply, command?}` (`command` = `fly_to` camera move) |
| `GET` | `/ocean-data` | Globe data layer (`SOURCE`: `live` or `simulated`, cached 15 min) |
| `POST` | `/sentinel` | AI hazard verdict for one observation |
| `POST` | `/plan-route` | `{start_lat, start_lng, end_lat, end_lng, vessel_speed?}` → route report |
| `POST` | `/explain-decision` | Why the chosen route beats the alternatives |
| `POST` | `/analyze` | Tactical SITREP for a historical storm |
| `POST` | `/analyze-situation` | Strategic SITREP for the Situation Room map |
| `POST` | `/species-info` | AI species profile |
| `POST` | `/species-map` | OBIS occurrence points for a species |
| `POST` | `/analyze-suitability` | Habitat suitability under a climate/human-pressure scenario |

The backend is **stateless**: the client sends its active route and camera position with each chat message, so multiple users never see each other's context.

---

## Author

**Vedant Dubey**: [@vedantdubey2407](https://github.com/vedantdubey2407)
