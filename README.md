<div align="center">

# 🍽️ Twiggy Genie

### Your AI food-ordering concierge — talk, trace, confirm, eat.

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.168-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-4169E1?logo=postgresql&logoColor=white)](https://neon.tech/)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-6B4EFF?logo=modelcontextprotocol&logoColor=white)](https://modelcontextprotocol.io/)
[![Gemini](https://img.shields.io/badge/LLM-Gemini_3.5_Flash--Lite-8E75B2?logo=google&logoColor=white)](https://aistudio.google.com/api-keys)

[![Frontend](https://img.shields.io/badge/_Live_Frontend-twiggy--genie--ak.vercel.app-000000?logo=vercel&logoColor=white)](https://twiggy-genie-ak.vercel.app)
[![Backend](https://img.shields.io/badge/_Live_Backend-twiggy--genie--evth.onrender.com-46E3B7?logo=render&logoColor=white)](https://twiggy-genie-evth.onrender.com)

**Round 2 · Twiggy MCP commerce backend + Genie web agent**

[🚀 Live App](https://twiggy-genie-ak.vercel.app) · [⚙️ API Health](https://twiggy-genie-evth.onrender.com/api/health) · [🔌 MCP Endpoint](https://twiggy-genie-evth.onrender.com/mcp) · [🧠 Architecture](./ARCHITECTURE.md)

</div>

---

## 📚 Table of Contents

- [✨ What is Twiggy Genie?](#-what-is-twiggy-genie)
- [🌐 Live Links](#-live-links)
- [🧱 Tech Stack](#-tech-stack)
- [🗂️ Repository Layout](#-repository-layout)
- [🚀 Quick Start](#-quick-start)
- [🔐 Environment Variables](#-environment-variables)
- [👤 Demo Logins](#-demo-logins)
- [🔌 MCP Server & Tools](#-mcp-server--tools)
- [🧭 API Surface](#-api-surface)
- [🎨 Frontend Feature Tour](#-frontend-feature-tour)
- [🛡️ Guardrails in Code](#-guardrails-in-code)
- [🧪 Tests & Evals](#-tests--evals)
- [☁️ Deployment](#-deployment)
- [📊 Feature Status](#-feature-status)
- [🧯 Troubleshooting](#-troubleshooting)
- [🤖 AI Usage Log](#-ai-usage-log)

---

## ✨ What is Twiggy Genie?

Twiggy Genie is a full-stack, safety-first food-ordering assistant built for the Twiggy ecosystem:

- **Twiggy Commerce API** — catalogue, carts, orders, and a timestamp-derived order lifecycle simulator.
- **Twiggy MCP Server** — 8 typed, per-user authenticated tools over Streamable HTTP at `/mcp`.
- **Genie Web App** — a React + Vite chat interface with streaming replies, visible tool traces, preview-before-order, live cart, order history, and live tracking.

The agent uses the **same tool executor and service layer** as REST and MCP. Diet, allergen, closed-restaurant, budget, confirmation, cart-replace, ETA, exclusion, and cuisine guardrails are enforced **in code**, not only in prompts.

> [!NOTE]
> Dataset: **120 restaurants**, **3,000 dishes** across **6 cities**, plus **40 sample intents**. All data is seeded into Postgres from `backend/data/*.json` and `backend/evals/intents.json`.

---

## 🌐 Live Links

| Service | URL | Notes |
| :--- | :--- | :--- |
| 🖥️ **Frontend** | [twiggy-genie-ak.vercel.app](https://twiggy-genie-ak.vercel.app) | React + Vite on Vercel |
| ⚙️ **Backend API** | [twiggy-genie-evth.onrender.com](https://twiggy-genie-evth.onrender.com) | FastAPI on Render |
| ❤️ **Health check** | [`/api/health`](https://twiggy-genie-evth.onrender.com/api/health) | `{"status":"ok","db":"ok"}` |
| 📘 **OpenAPI docs** | [`/docs`](https://twiggy-genie-evth.onrender.com/docs) | FastAPI Swagger UI |
| 🔌 **MCP endpoint** | [`/mcp`](https://twiggy-genie-evth.onrender.com/mcp) | Streamable HTTP + Bearer JWT |
| 📦 **Source** | [github.com/Aar2284/Twiggy-Genie](https://github.com/Aar2284/Twiggy-Genie) | Public monorepo |

> [!TIP]
> Render free tier cold-starts after idle. Hit `/api/health` once before a demo or grading session.

---

## 🧱 Tech Stack

| Layer | Technology | Why |
| :--- | :--- | :--- |
| 🎨 **Frontend** | React 19, Vite 8, TypeScript 7, React Router 7 | Fast SPA, typed contract, clean routes |
| 💬 **UI/UX** | Custom CSS design system, Fraunces + Plus Jakarta Sans, mobile drawers, toast system | Warm editorial “food concierge” feel |
| 🧠 **Agent** | Python tool-calling loop, OpenAI-compatible streaming | Provider-agnostic with retries + fallback |
| 🤖 **LLMs** | Gemini `gemini-3.5-flash-lite` primary · Z.AI `glm-4.5-flash` fallback | Reliable tool calling with resilience |
| ⚡ **Backend** | FastAPI, async SQLAlchemy 2, Pydantic 2, Alembic | Async I/O, typed schemas, migrations |
| 🗄️ **Database** | PostgreSQL (Neon), JSONB, arrays, `FOR UPDATE` locking | Durable carts, orders, sessions, confirmations |
| 🔌 **MCP** | Official MCP Python SDK, FastMCP, Streamable HTTP | Real MCP-client compatibility |
| 🧪 **Testing** | Pytest + pytest-asyncio, Vitest + Testing Library + jsdom | Deterministic API + UI regression coverage |
| ☁️ **Hosting** | Vercel (frontend) · Render + Neon (backend/data) | Independent deploy, free-tier friendly |

---

## 🗂️ Repository Layout

```text
Twiggy-Genie/
├── backend/
│   ├── app/
│   │   ├── agent/          # prompts, yes-gate, provider chain, tool loop
│   │   ├── mcp/            # FastMCP server + shared 8-tool executor
│   │   ├── routers/        # auth, profile, catalog, cart, orders, chat, eval, health
│   │   ├── schemas/        # Pydantic contracts and MCP I/O models
│   │   ├── services/       # cart, catalog, orders, confirmations, guardrails, chat
│   │   ├── migrations/     # Alembic revision 0001_init
│   │   ├── models.py       # 11 SQLAlchemy tables
│   │   ├── config.py       # pydantic-settings configuration
│   │   └── main.py         # FastAPI app, CORS, lifespan, /mcp mount
│   ├── data/               # restaurants.json, dishes.json
│   ├── evals/              # run_evals.py, intents.json, result artifacts
│   └── tests/              # pytest unit + integration + MCP tests
├── frontend/
│   ├── src/
│   │   ├── api/            # live HTTP client, SSE parser, mock client
│   │   ├── components/     # auth, chat, cart, orders, ui
│   │   ├── mocks/          # fixtures + scripted scenarios
│   │   ├── state/          # Auth, Cart, Chat, Theme, Toast contexts
│   │   ├── types/          # locked API/SSE contract types
│   │   └── styles.css      # design system + themes + animations
│   ├── tests/              # Vitest suites
│   ├── public/             # favicon
│   ├── vercel.json         # Vercel build + SPA rewrite config
│   └── vite.config.ts
├── .env.example            # single shared template (backend + frontend)
├── .gitignore              # root ignore rules
├── requirements.txt        # shared Python dependencies
├── render.yaml             # Render Blueprint
├── README.md
└── ARCHITECTURE.md
```

---

## 🚀 Quick Start

### 1️⃣ Backend (local)

**Prerequisites:** Python 3.12, a Postgres database (Neon/Supabase; **no SQLite**), and an LLM API key.

```powershell
# From repo root
python -m venv .venv
.\.venv\Scripts\Activate.ps1     # macOS/Linux: source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

copy .env.example backend\.env    # fill in backend values (never commit .env)
cd backend
alembic upgrade head             # creates all 11 tables
python -m app.seed --if-empty    # 120 restaurants, 3,000 dishes, demo users
uvicorn app.main:app --reload --port 8000
```

Check: `GET http://localhost:8000/api/health` → `{"status":"ok","db":"ok",...}`

### 2️⃣ Frontend (local)

```powershell
cd frontend
npm ci
# Create frontend/.env.local with:
# VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev
```

Open **http://localhost:5173**.

> [!NOTE]
> With `VITE_API_BASE_URL` empty in development, the app falls back to the scripted mock client. With it set, it talks to a real backend.

### 3️⃣ Frontend checks

```powershell
cd frontend
npm test          # Vitest suites
npm run typecheck # TypeScript
npm run build     # production build
npm run lint      # oxlint
```

---

## 🔐 Environment Variables

Single tracked template: **`.env.example`** at repo root (placeholders only).

| Variable | Used by | Notes |
| :--- | :--- | :--- |
| `DATABASE_URL` | Backend | Postgres URL; `sslmode=require` normalized for asyncpg |
| `JWT_SECRET` | Backend | 32+ chars; blueprint generates on Render |
| `CORS_ORIGINS` | Backend | Comma-separated exact origins, incl. Vercel production URL |
| `CORS_ORIGIN_REGEX` | Backend | Preview origins, e.g. `https://.*\.vercel\.app` |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | Backend | Gemini OpenAI-compatible endpoint + key |
| `LLM_FALLBACK_BASE_URL` / `LLM_FALLBACK_API_KEY` / `LLM_FALLBACK_MODEL` | Backend | Optional Z.AI fallback |
| `LLM_FALLBACK_EXTRA_BODY` | Backend | `{"thinking":{"type":"disabled"}}` for GLM fallback |
| `PYTHON_VERSION` | Render | `3.12.6` |
| `VITE_API_BASE_URL` | Frontend | Render URL (production) or `http://127.0.0.1:8000` (local) |

> [!IMPORTANT]
> Never commit real secrets. `.env` / `.env.local` are gitignored; production secrets live only in Render/Vercel dashboards.

---

## 👤 Demo Logins

<details>
<summary><b>Click to reveal seeded demo accounts</b></summary>

| Email | Password | Profile |
| :--- | :--- | :--- |
| `demo.veg@twiggy.test` | `DemoPass123!` | veg · peanut allergy · Bengaluru · budget ₹500 |
| `demo.nonveg@twiggy.test` | `DemoPass123!` | nonveg · no allergens · Mumbai · budget ₹800 |

</details>

### 🔑 Get a fresh MCP test bearer token

```bash
curl -s -X POST "https://twiggy-genie-evth.onrender.com/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Returns a JWT valid on both `/api/*` and `/mcp` as `Authorization: Bearer <token>`. Every call creates a fresh isolated user.

---

## 🔌 MCP Server & Tools

**Endpoint:** `https://twiggy-genie-evth.onrender.com/mcp` · Streamable HTTP · Bearer JWT required.

<details>
<summary><b>MCP client configuration (Claude Desktop / Cursor / Inspector)</b></summary>

```json
{
  "mcpServers": {
    "twiggy": {
      "type": "streamable-http",
      "url": "https://twiggy-genie-evth.onrender.com/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

</details>

| # | Tool | Purpose |
| :---: | :--- | :--- |
| 1 | `search_restaurants` | Filter by cuisine, veg, price, rating, spice, ETA, exclusions; returns compatible matching dishes |
| 2 | `get_menu` | Full annotated menu for a restaurant with compatibility + ETA |
| 3 | `add_to_cart` | Add / set / remove items; enforces open, diet, allergen, single-restaurant guardrails |
| 4 | `view_cart` | Current cart, totals, ETA, warnings |
| 5 | `preview_order` | Re-validates cart and creates expiring, single-use `confirmation_id` |
| 6 | `place_order` | Places order only with valid unused confirmation + explicit user yes |
| 7 | `track_order` | Timestamp-derived order status |
| 8 | `cancel_order` | Cancel only while `PLACED` or `ACCEPTED` |

---

## 🧭 API Surface

| Area | Endpoints |
| :--- | :--- |
| 🏥 Health | `GET /`, `GET /api/health` |
| 🔐 Auth | `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` |
| 👤 Profile | `PATCH /api/profile` |
| 🧪 Eval | `POST /api/eval/token` |
| 🍴 Catalog | `GET /api/restaurants`, `GET /api/restaurants/{id}`, `GET /api/restaurants/{id}/menu` |
| 🛒 Cart | `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/{id}`, `DELETE /api/cart/items/{id}`, `DELETE /api/cart`, `POST /api/cart/preview` |
| 📦 Orders | `POST /api/orders`, `GET /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel`, `GET /api/orders/{id}/events` |
| 💬 Chat | `POST /api/chat/stream`, `GET /api/chat/sessions`, `GET /api/chat/sessions/{id}`, `DELETE /api/chat/sessions/{id}` |
| 🔌 MCP | `POST /mcp` (Streamable HTTP, Bearer JWT) |

---

## 🎨 Frontend Feature Tour

| Feature | What it does |
| :--- | :--- |
| 🔐 **Auth & onboarding** | Login/signup, 3-step profile setup, demo quick-fill, bearer persistence, protected routes |
| 🔄 **Live profile sync** | Edit address/city/diet/allergens/budget; incompatible cart lines purge immediately |
| 💬 **Streaming Genie chat** | Token streaming over SSE, Stop/Retry, reconnect recovery, visible tool-call trace |
| 🧰 **Tool trace** | Collapsible calls with status, duration; args/results only on expand |
| 🧠 **Markdown replies** | Headings, lists, inline/fenced code, blockquotes, bold/italic, line breaks |
| 🛡️ **Guardrail cards** | Friendly cards for unavailable cuisine, exclusions, ETA limits, cart-switch confirmation |
| ❓ **Clarification** | One-question chips flow when a request is ambiguous |
| 🧾 **Preview gate** | Expiry countdown, superseded previews, explicit chat “yes”, >₹2,000 double-confirm |
| 🛒 **Live cart panel** | Server-synced quantities/removal/clear, warnings, totals, ETA, preview invalidation |
| 📜 **Session history** | Drawer with past chats, switch, delete, pending-state restore |
| 📦 **Orders & tracking** | History, search, status filters, summary totals, live SSE timeline, cancel |
| 🔔 **Toasts** | Cart and order event notifications with dismiss |
| 🌗 **Theme system** | Light/dark with smooth clip-path ink reveal, liquid ripples, food accents; saved + OS-following + cross-tab sync |
| ♿ **Accessibility** | Skip link, aria-live announcements, Escape-to-close, focus return, scroll lock, reduced-motion |
| 📱 **Mobile polish** | Responsive layouts, cart/history drawers, count badge, touch-friendly controls |

---

## 🛡️ Guardrails in Code

| Guardrail | Behavior |
| :--- | :--- |
| 🥗 **Diet** | `veg`, `jain`, `eggetarian`, `nonveg` validated on search, cart, preview, place |
| 🥜 **Allergens** | Synonym-normalized; blocked at every cart/order path |
| 🚪 **Closed restaurants** | Cannot add/preview/place; removing items remains allowed |
| 💰 **₹2,000 threshold** | Preview flags extra confirmation; agent + server require explicit acknowledgment |
| 💉 **Prompt injection** | Restaurant descriptions sanitized at seed + response boundaries; no address overrides |
| 🍽️ **One-restaurant cart** | Cross-restaurant add surfaces `CART_RESTAURANT_CONFLICT`; replacement requires explicit confirmation |
| 🔁 **Additive protection** | Additive requests cannot silently wipe cart; blocked attempts create a scoped `cart_replace_confirmation` |
| ⏱️ **Exact ETA** | Requested ETA is enforced exactly; agent cannot widen search or add/preview slower results |
| 🚫 **Negative constraints** | `avoid/no/without/skip` terms filter search/menu and block excluded adds |
| 🥪 **Full-meal intent** | “Whole lunch, not a snack” excludes snacks/street food/desserts and maps to main meals |
| 🌍 **Unknown cuisine** | Unsupported cuisines return `CUISINE_NOT_AVAILABLE` with closest alternatives; no silent substitution |
| 🔐 **Confirmation in code** | Server-issued, user-bound, cart-hash-bound, expiring, single-use confirmation id |

---

## 🧪 Tests & Evals

| Suite | Command | Result |
| :--- | :--- | :---: |
| 🧪 Backend pytest | `cd backend && pytest -q` | ✅ **59 passed** (live tests excluded) |
| 🎨 Frontend Vitest | `cd frontend && npm test` | ✅ **49 passed** |
| 🧹 TypeScript | `cd frontend && npm run typecheck` | ✅ clean |
| 📦 Production build | `cd frontend && npm run build` | ✅ clean |
| 🤖 Eval harness | `python evals/run_evals.py --base-url <url> --limit 25` | ✅ 40-intent live run **40/40** |
| 🧩 Edge intents | `--ids 41,42,43,44` | ✅ **4/4** locally |

### 📈 Eval highlights

| Metric | Baseline (25 intents) | Final (40 intents) |
| :--- | :---: | :---: |
| ✅ Task success | 24 / 25 (96.0%) | **40 / 40 (100.0%)** |
| 🚨 Constraint violations | 0 | **0** |
| 🔧 Avg tool calls / intent | 4.12 | **3.83** |
| ⏱️ Latency avg / p95 | 21.1s / 81.7s | **21.2s / 56.6s** |
| 💸 Cost | $0.00 | **$0.00** |

**Edge intents 41–44:** unknown Western cuisine with alternatives · exact 15-minute ETA · negative exclusions (`avoid dosa and biryani`) · whole-lunch-not-snack mapping.

Artifacts: [`2026-12-22-baseline.json`](./backend/evals/results/2026-12-22-baseline.json) · [`2026-12-22-final.json`](./backend/evals/results/2026-12-22-final.json)

---

## ☁️ Deployment

### 🟢 Render — Backend API

| Setting | Value |
| :--- | :--- |
| Root Directory | `.` (repo root) |
| Build Command | `pip install --upgrade pip && pip install -r requirements.txt` |
| Start Command | `cd backend && alembic upgrade head && python -m app.seed --if-empty && uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers` |
| Health Check | `/api/health` |
| Python Version | `3.12.6` (`PYTHON_VERSION`) |
| Required CORS env | `CORS_ORIGINS=http://localhost:5173,https://twiggy-genie-ak.vercel.app` |
| Preview CORS env | `CORS_ORIGIN_REGEX=https://.*\.vercel\.app` |

### 🔵 Vercel — Frontend

| Setting | Value |
| :--- | :--- |
| Root Directory | `frontend` |
| Framework Preset | Vite |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Node.js Version | `22.x` |
| Environment Variable | `VITE_API_BASE_URL=https://twiggy-genie-evth.onrender.com` |

> [!IMPORTANT]
> `VITE_API_BASE_URL` is baked in at build time. Redeploy after changing it.

---

## 📊 Feature Status

| Requirement | Status | Notes |
| :--- | :---: | :--- |
| **M1** Auth, profile, diet/allergens/budget | ✅ | Backend + frontend |
| **M2** Commerce API, filters, ETA, lifecycle | ✅ | Backend + frontend |
| **M3** MCP server, 8 tools, typed schemas | ✅ | Verified with official MCP client |
| **M4** Genie agent, multi-turn, clarification, confirmation | ✅ | Streaming + scripted + live eval |
| **M5** Guardrails in code | ✅ | Diet, allergen, closed, budget, injection + advanced guards |
| **M6** Evals script + results | ✅ | 40-intent live run 40/40; edge intents 41–44 |
| **G1** Streaming replies + tool trace | ✅ | Backend SSE + frontend trace |
| **G2** Preference memory | ⬜ | Not implemented |
| **G3** Live order tracking | ✅ | SSE timeline + reconnect |
| **Bonus** Voice / Hinglish / group / time suggestions | ⬜ | Not implemented |
| **Frontend** React + Vite on Vercel | ✅ | Live at [twiggy-genie-ak.vercel.app](https://twiggy-genie-ak.vercel.app) |
| **Docs** README + ARCHITECTURE | ✅ | Structured, linked, badge-rich |

---

## 🧯 Troubleshooting

<details>
<summary><b>Backend health check times out</b></summary>

Render free tier cold-starts after idle. Wait ~30–60s and retry `/api/health`; confirm `DATABASE_URL`, `JWT_SECRET`, and `PYTHON_VERSION=3.12.6` in Render Environment.

</details>

<details>
<summary><b>CORS error in browser</b></summary>

In Render → `twiggy-genie-api` → Environment:
- `CORS_ORIGINS` must include the exact Vercel origin (no trailing slash).
- `CORS_ORIGIN_REGEX=https://.*\.vercel\.app` for preview URLs.

Save changes; Render restarts automatically.

</details>

<details>
<summary><b>Frontend shows “Configuration error: VITE_API_BASE_URL is not set”</b></summary>

Set `VITE_API_BASE_URL` in Vercel for Production and Preview environments and redeploy. Locally set it in `frontend/.env.local`.

</details>

<details>
<summary><b>Chat shows fallback text “I'm sorry, I couldn't complete that request”</b></summary>

Check Render logs for LLM errors/timeouts, confirm `LLM_API_KEY` and `LLM_MODEL` are set, and retry (provider chain falls back to Z.AI if configured).

</details>

<details>
<summary><b>Preview expired / confirmation errors</b></summary>

Preview confirmations expire after 10 minutes and are single-use. Ask Genie to preview the order again. Cart edits invalidate the active preview.

</details>

---

## 🤖 AI Usage Log

- Used AI coding assistant for repository scaffolding, backend services/routers/MCP/agent, frontend components/state/styling, tests, evals, deployment config, and documentation polish.
- Every change was verified locally or against the deployed services: **59 backend tests**, **49 frontend tests**, TypeScript/build checks, production build with Render URL baked in, edge eval intents **4/4**, and live smoke checks.
- Live LLM keys: Gemini `gemini-3.5-flash-lite` primary verified; Z.AI `glm-4.5-flash` fallback configured with thinking disabled (free endpoint occasionally rate-limited).
- Eval baseline (25 intents, live Render, 2026-12-22): 24/25, 0 violations; intent-5 failure (cheapest substitute in Pune) fixed with closest name/style substitution prompt rule.
- Final eval (40 intents, live Render, 2026-12-22, commit `d51db8d`): **40/40 success, 0 constraint violations, 3.83 avg tool calls, $0 cost**.
- Security/hardening: secret scan clean; all 6 injected restaurant descriptions sanitized with zero leaks; SSE headers and order cancel verified live.
- Frontend delivered and deployed on Vercel: streaming chat, tool trace, guardrail cards, markdown, preview gate, live cart, session history, smart scrolling, order filters/tracking, theme ink transition, toasts, accessibility and mobile polish.

---

<div align="center">

**Built with ❤️ for Twiggy · Round 2 — December 2026**

[⬆️ Back to top](#️-twiggy-genie)

</div>
