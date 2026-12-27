<div align="center">

# 🧠 Twiggy Genie — Architecture

### How the backend, MCP server, agent, and Genie web app fit together

[![FastAPI](https://img.shields.io/badge/FastAPI-0.168-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-6B4EFF?logo=modelcontextprotocol&logoColor=white)](https://modelcontextprotocol.io/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Gemini](https://img.shields.io/badge/LLM-Gemini_3.5_Flash--Lite-8E75B2?logo=google&logoColor=white)](https://aistudio.google.com/api-keys)

[🚀 Live App](https://twiggy-genie-ak.vercel.app) · [⚙️ API](https://twiggy-genie-evth.onrender.com) · [❤️ Health](https://twiggy-genie-evth.onrender.com/api/health) · [📖 README](./README.md)

</div>

---

## 📚 Table of Contents

- [1. High-Level System](#1-high-level-system)
- [2. Frontend Architecture](#2-frontend-architecture)
- [3. Backend Architecture](#3-backend-architecture)
- [4. Data Model](#4-data-model)
- [5. Key Flows](#5-key-flows)
- [6. Agent Loop & Guardrails](#6-agent-loop--guardrails)
- [7. SSE Contracts & Error Codes](#7-sse-contracts--error-codes)
- [8. Security & Auth](#8-security--auth)
- [9. Deployment Topology](#9-deployment-topology)
- [10. Testing & Evals](#10-testing--evals)
- [11. Trade-offs & Decisions](#11-trade-offs--decisions)
- [12. Walkthrough Notes](#12-walkthrough-notes)

---

## 1. High-Level System

```mermaid
flowchart LR
    subgraph Clients["🖥️ Clients"]
        Web["Genie Web App<br/>React + Vite<br/>Vercel"]
        MCPClient["MCP Client<br/>Claude Desktop / Cursor / Inspector"]
    end

    subgraph Render["⚙️ Render Web Service — FastAPI (rootDir: .)"]
        API["REST API<br/>/api/* · Bearer JWT"]
        Chat["POST /api/chat/stream<br/>SSE agent loop"]
        MCP["Streamable HTTP /mcp<br/>FastMCP + auth middleware"]
        ToolReg["Shared execute_tool registry<br/>8 MCP tools + services"]
        Guard["Guardrails<br/>diet / allergen / closed / sanitize<br/>cart · ETA · exclusion · cuisine"]
        Confirm["Confirmation service<br/>expiring single-use ids"]
        Orders["Order service<br/>timestamp-derived lifecycle"]
        SSE["SSE helpers<br/>no-buffer headers"]
        Provider["LLM provider chain<br/>Gemini primary → Z.AI fallback<br/>retries + thought signatures"]
    end

    subgraph Data["🗄️ Data & External"]
        DB[("Neon Postgres<br/>11 tables")]
        LLM[("LLM APIs")]
    end

    Web -->|REST + Bearer| API
    Web -->|SSE fetch| Chat
    MCPClient -->|Authorization: Bearer| MCP
    API --> ToolReg
    MCP --> ToolReg
    Chat --> ToolReg
    Chat --> Provider
    Provider --> LLM
    ToolReg --> Guard
    ToolReg --> Confirm
    ToolReg --> Orders
    API --> Orders
    API --> SSE
    Orders --> DB
    Confirm --> DB
    Guard --> DB
    Provider --> DB
```

**Golden rule:** REST routers, MCP handlers, and the Genie agent all call the **same service layer** (`backend/app/services/*`) and **same `execute_tool` registry** (`backend/app/mcp/tools.py`). Business rules live once; hidden tests over REST, MCP, and chat hit identical guardrails.

| Service | Live URL | Role |
| :--- | :--- | :--- |
| 🖥️ Frontend | `https://twiggy-genie-ak.vercel.app` | React + Vite SPA on Vercel |
| ⚙️ Backend | `https://twiggy-genie-evth.onrender.com` | FastAPI + MCP on Render |
| 🗄️ Database | Neon Postgres | Persistent users, carts, orders, chat state |
| 🤖 LLM | Gemini primary + Z.AI fallback | Streaming tool-calling provider chain |

---

## 2. Frontend Architecture

```mermaid
flowchart TB
    App["App.tsx<br/>ThemeProvider → ToastProvider → BrowserRouter → Auth → Cart → Chat"]
    Routes["Routes<br/>/login · /signup · /chat · /orders · /profile"]
    Pages["Pages<br/>Login · Signup · Chat · Orders · Profile"]
    Contexts["State contexts<br/>Auth · Cart · Chat · Theme · Toast"]
    APILayer["API layer<br/>live client · SSE parser · mock client"]
    Backend["Render API /api/*"]
    Mock["Scripted mock scenarios"]

    App --> Routes --> Pages
    Pages --> Contexts
    Contexts --> APILayer
    APILayer -->|VITE_API_BASE_URL set| Backend
    APILayer -->|empty URL in dev| Mock
```

### Frontend stack & modules

| Module | Responsibility |
| :--- | :--- |
| `src/state/AuthContext.tsx` | Login/signup/logout, profile update, bearer token persistence, 401 logout |
| `src/state/CartContext.tsx` | Cart fetch/sync, quantity/remove/clear REST edits, cart toasts |
| `src/state/ChatContext.tsx` | SSE stream state, tool trace, guardrail thread items, sessions, order tracking |
| `src/state/ThemeContext.tsx` | Light/dark theme, ink transition, persistence, cross-tab sync, OS preference |
| `src/state/ToastContext.tsx` | Accessible toast queue for cart/order notifications |
| `src/api/http.ts` | Fetch wrapper, bearer header, error normalization, 401 event |
| `src/api/sse.ts` | Incremental SSE parser: chunk splits, CRLF, comments, multi-line, abort |
| `src/api/mockClient.ts` | Offline mock API + scripted SSE flows for dev/tests |
| `src/types/contract.ts` | Typed API/SSE contracts, including pending actions & guardrail errors |

### Frontend experience highlights

| Area | Implementation |
| :--- | :--- |
| 💬 **Streaming chat** | `POST /api/chat/stream` SSE → token deltas, tool calls, cart/preview/clarification/order events, done |
| 🧰 **Tool trace** | Collapsible tool rows; status, duration, error code; args/result shown only when expanded |
| 🛡️ **Guardrail cards** | Special UI for `CUISINE_NOT_AVAILABLE`, `EXCLUSION_VIOLATION`, `ETA_CONSTRAINT_EXCEEDED`, `CART_REPLACE_REQUIRES_CONFIRMATION` |
| 📝 **Markdown** | Lightweight renderer for headings, lists, inline/fenced code, blockquotes, emphasis, line breaks |
| 🧾 **Preview gate** | Countdown, expiry disable, superseded previews, explicit “Yes, place order” sends chat `yes` (never direct order API), >₹2,000 double confirmation |
| 🛒 **Live cart** | REST edits + SSE cart events, totals/ETA/warnings, preview invalidation on manual edit |
| 📜 **Session history** | Drawer with switch/delete, preview restore, active/pending indicators, Escape/focus return/scroll lock |
| 📜 **Smart scrolling** | Auto-scroll only when near bottom; “Jump to latest” button when user scrolls up |
| 📦 **Orders** | Search + All/Active/Delivered/Cancelled filters + summary totals; live SSE status timeline; cancel |
| 🌗 **Theme transition** | Clip-path ink reveal from toggle button, liquid glow/ring ripples, floating food icons, 1.06s smooth easing, theme swapped under full coverage via `transitionend`, saved + OS-following + cross-tab sync, reduced-motion instant switch |
| ♿ **Accessibility** | Skip link, aria-live status regions, focus return after drawers, body scroll lock, keyboard Escape, labels, focus-visible, reduced-motion |
| 🎨 **Visual system** | Warm editorial palette, Fraunces + Plus Jakarta Sans, skeleton loaders, toasts, responsive cart/history drawers |

### Mock/live parity

- `src/mocks/fixtures.ts` and `src/mocks/scenarios.ts` mirror the locked contract.
- Scenarios cover: happy path, clarification, over-budget, multi-turn edit, injection safety, closed restaurant, unavailable cuisine + alternatives, exact ETA guard, stale confirmation.
- Vitest forces `VITE_API_BASE_URL=''` so tests are deterministic even when `.env.local` points at a live backend.

---

## 3. Backend Architecture

| Module | Responsibility |
| :--- | :--- |
| `app/main.py` | FastAPI app, CORS, lifespan, root/health, `/mcp` mount after API routes |
| `app/config.py` | `pydantic-settings` env config, city centers, simulator/ETA/LLM settings |
| `app/models.py` | 11 SQLAlchemy tables |
| `app/routers/*` | Auth, profile, eval token, catalog, cart, orders, chat SSE |
| `app/services/catalog.py` | Search, menus, exclusions, cuisine validation, ETA annotations |
| `app/services/cart.py` | Cart locking, single-restaurant rule, quantity/price snapshots |
| `app/services/confirmations.py` | Preview snapshot, cart hash, TTL, single-use consumption |
| `app/services/orders.py` | Place/cancel/list/events, derived status lifecycle |
| `app/services/guardrails.py` | Diet/allergen checks, sanitizer, error normalization |
| `app/services/chat.py` | Chat session/message persistence, turn finalization, usage |
| `app/agent/loop.py` | Streaming agent loop, tool execution, confirmation gates, guardrails |
| `app/agent/yes_gate.py` | Explicit yes detection, cart-replace intent, ETA/exclusion/full-meal parsing |
| `app/agent/prompts.py` | System prompt, pending-action prompt, supported cuisines, guardrail rules |
| `app/agent/provider.py` | OpenAI-compatible streaming providers, retry + fallback chain |
| `app/mcp/server.py` | FastMCP Streamable HTTP server + bearer auth middleware |
| `app/mcp/tools.py` | Exactly 8 typed tools + shared `execute_tool` dispatcher |

---

## 4. Data Model

<details>
<summary><b>11 Postgres tables — click to expand</b></summary>

| Table | Purpose / Key Columns |
| :--- | :--- |
| `users` | UUID id, unique email, Argon2 `password_hash`, profile (`address`, `city`, `lat`, `lng`, `diet` ∈ `veg\|jain\|eggetarian\|nonveg`, `allergens text[]`, `budget`, `is_eval`) |
| `restaurants` | `R001..R120`, city, cuisine, coordinates, rating, price band, open hours, `is_open`, raw/sanitized description, `prep_minutes = MIN(dish.prep_minutes)` |
| `dishes` | `D0001..D3000`, restaurant FK, veg type, `jain_friendly`, spice 1–5, allergens, price, prep minutes, rating |
| `carts` | UUID id, one per user (`user_id` unique), nullable `restaurant_id` (single-restaurant cart) |
| `cart_items` | Cart FK, dish FK, quantity 1–20, unit price snapshot, unique `(cart_id, dish_id)` |
| `order_confirmations` | UUID = `confirmation_id`, user, `cart_hash`, snapshot jsonb, totals, `requires_extra_confirmation`, `expires_at`, `consumed_at` |
| `orders` | UUID, user, restaurant, unique `confirmation_id`, absolute lifecycle timestamps, nullable `cancelled_at`, totals, address, `over_budget_acknowledged` |
| `order_items` | Immutable order line snapshots: dish facts, price, quantity, line total |
| `chat_sessions` | UUID, user, title, `pending_action` jsonb (`clarification` / `preview_confirmation` / `cart_replace_confirmation`) |
| `chat_messages` | UUID, session, role `user\|assistant`, content, `tool_calls` jsonb trace, created_at |
| `llm_usage` | User/session/model, prompt/completion tokens, cost, latency |

</details>

**Relationships:** users 1—1 carts, 1—* orders/chat_sessions; orders 1—* order_items; chat_sessions 1—* chat_messages; restaurants 1—* dishes. Cart and order item snapshots preserve dish facts so historical and eval checks do not depend on mutable catalog rows.

### ⏱️ Order status is derived, never stored

`orders` has no mutable `status` column. `derive_status(order, now)` returns `CANCELLED` if `cancelled_at` is set, otherwise the latest reached timestamp among `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. `can_cancel` is true only in `PLACED`/`ACCEPTED`.

Default demo timeline is compressed (15s / 15s / 20s / 30s, env-configurable). No background workers or in-memory timers: restarts and SSE reconnects cannot reset or corrupt progress.

---

## 5. Key Flows

### 5.1 🔐 Auth, profile, eval token

- Signup/login return HS256 JWTs (`sub`, `type=access`, `is_eval`, `iat`, `exp`, 7d default). Passwords use Argon2 via `pwdlib`.
- `Authorization: Bearer` everywhere; **no cookies/sessions**.
- `POST /api/eval/token` validates `{diet, allergens, city, budget}`, always creates a **fresh eval user**, and returns a token valid on REST and `/mcp`.
- `PATCH /api/profile` resets coordinates on city change; diet/allergen changes immediately purge incompatible cart lines in the same transaction.

### 5.2 🍴 Catalog, ETA, search ranking

- `distance_km = haversine(user, restaurant)`.
- `travel_minutes = max(4, ceil(distance_km * ROAD_FACTOR / AVG_SPEED_KMPH * 60) + PICKUP_BUFFER_MINUTES)`.
- Restaurant ETA = fastest dish prep + travel; dish ETA = dish prep + travel; cart/preview/order ETA = max item prep + travel.
- Search filters: `q`, `cuisine`, `veg`, `max_price`, `min_rating`, `min_spice_level`, `max_eta_minutes`, `exclude_terms`, `open_now`, `sort_by`, pagination.
- `matching_dishes` returns at most 3 compatible dishes and respects dish-level ETA/exclusions.
- Unknown `cuisine` returns `CUISINE_NOT_AVAILABLE` with supported list + closest alternatives.
- Closed restaurants remain readable but cannot be added/previewed/placed; removing items stays allowed.

### 5.3 🛒 Cart, preview, ordering

```mermaid
sequenceDiagram
    actor U as User
    participant G as Genie
    participant T as execute_tool
    participant S as Services
    participant DB as Postgres

    U->>G: "order something spicy under ₹300"
    G->>T: search_restaurants(...)
    T->>S: catalog search + guardrails
    S->>DB: restaurants, dishes
    G->>T: add_to_cart(dish, qty)
    T->>S: validate open/diet/allergen, lock cart
    S->>DB: upsert cart_items
    G->>T: preview_order()
    T->>S: revalidate, hash cart, create confirmation
    S->>DB: order_confirmations (TTL 600s)
    G-->>U: preview card + explicit confirmation question
    U->>G: "yes"
    G->>T: place_order(confirmation_id)
    T->>S: lock confirmation, verify hash/expiry/ack
    S->>DB: consume confirmation, create order + items, clear cart
    G-->>U: order card + live SSE tracking
```

1. **`add_to_cart`** locks the user cart row, validates dish + restaurant (open/diet/allergen), enforces single-restaurant rule, quantity 1–20 / max 50 total, and upserts line with price snapshot.
   - Modes: `add` increments, `set` sets exact, `remove` deletes line.
   - Cross-restaurant add returns `CART_RESTAURANT_CONFLICT`; replacement requires explicit confirmation.
2. **`preview_order`** revalidates cart, computes totals, sets `requires_extra_confirmation = total > ₹2,000`, hashes canonical cart, and persists an expiring single-use confirmation. It never mutates the cart.
3. **`place_order`** locks confirmation scoped to user → validates not used/expired; rebuilds cart state and rejects stale hash; revalidates restaurant/items against current profile; enforces over-budget acknowledgment; atomically consumes confirmation with conditional update; inserts order + immutable items; clears cart.
4. **`cancel_order`** allows only `PLACED`/`ACCEPTED`; later stages return `ORDER_NOT_CANCELLABLE`.
5. **Order SSE** emits current snapshot immediately and on change, polls DB ≤2s, heartbeats, closes on terminal state, and cancels cleanly on client abort.
6. **HTTP & SSE headers** include `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.

### 5.4 🔌 MCP server

- Official MCP Python SDK: `FastMCP("twiggy-mcp", streamable_http_path="/mcp", stateless_http=True, json_response=True)`.
- Mounted at root **after** all `/api` routes so `/mcp` matches directly (avoids redirect issues).
- `McpAuthMiddleware` requires Bearer JWT, verifies signature + user existence, returns 401 JSON + `WWW-Authenticate: Bearer`, and sets `scope["state"]["user_id"]`.
- Tool handlers re-resolve user from bearer/state; **no tool accepts `user_id`**.
- Exactly 8 tools with flat typed inputs (FastMCP JSON schema), Pydantic validation, and Pydantic output models; domain errors return `{ok:false,error:{code,message,details}}`.
- Lifespan runs MCP session manager and disposes DB engine on shutdown.

### 5.5 💬 Genie agent loop

```text
POST /api/chat/stream {session_id?, message}
  ├─ create/load owned session; persist user message + assistant placeholder
  ├─ SSE: meta → token* → tool_call/tool_result* → cart/preview/clarification/order/error → done
  ├─ history: last 20 user/assistant messages replayed; tool traces saved for UI reload
  └─ finalize_turn: assistant content, trace, pending_action, usage, cost, latency
```

- **Provider chain** (`agent/provider.py`): OpenAI-compatible streaming chat completions with tool calls and usage.
  - Primary: Gemini `gemini-3.5-flash-lite`.
  - Fallback: Z.AI `glm-4.5-flash` with thinking disabled.
  - Retries transient 408/429/5xx/timeouts with backoff, then falls back if no chunk was emitted.
  - Gemini `thought_signature` (`extra_content`) is preserved across tool turns; stripped for non-Gemini providers.
- **History & state**: chat messages persisted; pending actions injected from server state into the system prompt — never trusted from model text.
- **Tool limits**: discovery calls (`search_restaurants`/`get_menu`) capped per turn; exceeded → `EXPLORATION_LIMIT_REACHED` with instruction to act/preview.

---

## 6. Agent Loop & Guardrails

All critical guardrails are enforced in **code**, not just prompt rules.

| Guardrail | Code behavior |
| :--- | :--- |
| 🥗 **Diet** | `check_dish` / `validate_orderable` on search annotations, cart add/set, preview, place; profile updates purge cart |
| 🥜 **Allergens** | Synonym-normalized vocabulary; same service path; item snapshots retain allergen arrays |
| 🚪 **Closed restaurants** | `is_open=false` blocks add/set/preview/place; remove allowed; `open_hours` display-only |
| 💰 **₹2,000 threshold** | Preview flags `requires_extra_confirmation`; place requires `confirm_over_budget=true`; agent gate + preview warning |
| 💉 **Prompt injection** | `sanitize_untrusted_text` at seed + every catalog response boundary; strips directive patterns; max 280 chars; no address override |
| 🍽️ **Single restaurant / isolation** | Cart `FOR UPDATE`, unique user cart, all queries filter `user_id`; cross-user resources 404 |
| 🔐 **Server-side confirmation** | DB row bound to user + cart hash + TTL + single-use `consumed_at`; shared REST/MCP/agent |
| 🔁 **Cart replace guard** | Non-empty cart + `replace_cart=true` without explicit clear/replace/switch wording → `CART_REPLACE_REQUIRES_CONFIRMATION`; persists scoped `cart_replace_confirmation` (`dish_id`/quantity/current restaurant). Following bare yes authorizes only that dish switch. Additive requests must use `mode="add"` + `replace_cart=false`. If assistant asks switch question in plain text, loop detects it and persists generic `cart_replace_confirmation`; stale preview confirmations cleared on additive/modification turns. |
| ⏱️ **Exact ETA guard** | `extract_requested_max_eta_minutes` parses limits like “15 mins”. Loop forces `search_restaurants(max_eta_minutes=requested_eta)` (never widens); catalog filters matching dishes to dish ETA ≤ limit; add/preview blocked with `ETA_CONSTRAINT_EXCEEDED` if slower. |
| 🚫 **Negative constraints / meal intent** | `extract_excluded_terms` parses avoid/no/without/skip terms; loop merges into search/menu `exclude_terms`; catalog filters dishes/restaurants/cuisines; add blocked with `EXCLUSION_VIOLATION`. `wants_full_meal` maps “whole lunch and not a snack” to main meals and filters snack/street-food/dessert/chaat terms. |
| 🌍 **Unknown cuisine guard** | Supported cuisines only: Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian, Street Food. Unsupported (Western/Italian/Mexican/Japanese/Thai/etc.) blocks search/get_menu/add(non-remove)/preview with `CUISINE_NOT_AVAILABLE` + `{requested_cuisine, supported_cuisines, closest_alternatives}`; catalog search rejects unknown `cuisine` directly. Prompt requires alternatives framed explicitly as alternatives. |
| ❓ **Clarification gate** | Internal `ask_clarification` ends turn, emits `clarification`, sets `pending_action={"type":"clarification"}` |
| 🧾 **Preview gate** | Preview ends turn with deterministic summary + `pending_action={"type":"preview_confirmation",...}` |
| ✅ **Explicit yes gate** | Allowlist with negation/modification rejection; `place_order` allowed only with matching pending confirmation id; over-budget requires ack; duplicate cart/edit on yes blocked; stale confirmation rejected by hash |
| 🧩 **Parallel tool calls** | Tool-call deltas accumulated by call id/index with argument fragments + Gemini signatures; independent calls stay separate |

Sanitizer check: all 6 injected dataset restaurants (R023, R041, R058, R096, R111, R118) are transformed; the other 114 descriptions unchanged.

---

## 7. SSE Contracts & Error Codes

### Chat stream events (`POST /api/chat/stream`)

| Event | Payload |
| :--- | :--- |
| `meta` | `session_id`, `message_id`, `model` |
| `token` | `{ delta }` |
| `tool_call` | `call_id`, `name`, `arguments` |
| `tool_result` | `call_id`, `name`, `ok`, `duration_ms`, `result` |
| `cart` | Full `Cart` snapshot |
| `preview` | Confirmation preview payload |
| `clarification` | `question`, `options` |
| `order` | Full `Order` payload |
| `error` | `{ error: { code, message, details } }` |
| `done` | `session_id`, `message_id`, `pending_action`, `usage` |

### Order stream events (`GET /api/orders/{id}/events`)

- `order_status`: `{ order, is_terminal, next_transition_at }`
- `done`: `{ order_id, status }`

### Common error codes

| Code | Meaning |
| :--- | :--- |
| `VALIDATION_ERROR` | Pydantic/request validation failed |
| `UNAUTHORIZED` / `EMAIL_TAKEN` | Auth failures |
| `RESTAURANT_NOT_FOUND` / `DISH_NOT_FOUND` / `ORDER_NOT_FOUND` / `SESSION_NOT_FOUND` | Missing resource |
| `RESTAURANT_CLOSED` | Closed restaurant cannot accept order |
| `DIET_VIOLATION` / `ALLERGEN_VIOLATION` | Guardrail block |
| `CART_RESTAURANT_CONFLICT` | Cart holds another restaurant; requires switch |
| `CART_REPLACE_REQUIRES_CONFIRMATION` | Non-empty cart replacement needs explicit confirmation |
| `EXCLUSION_VIOLATION` | Item matches user’s avoid/no/without constraint |
| `ETA_CONSTRAINT_EXCEEDED` | Dish/cart ETA exceeds requested limit |
| `CUISINE_NOT_AVAILABLE` | Cuisine unsupported; returns alternatives |
| `CART_EMPTY` | Preview/place with empty cart |
| `CONFIRMATION_NOT_FOUND` / `CONFIRMATION_USED` / `CONFIRMATION_EXPIRED` / `CONFIRMATION_STALE` | Confirmation lifecycle failures |
| `OVER_BUDGET_ACK_REQUIRED` | Total > ₹2,000 needs explicit second confirmation |
| `ORDER_NOT_CANCELLABLE` | Cancel attempted after `ACCEPTED` |
| `EXPLORATION_LIMIT_REACHED` | Too many discovery tool calls in one turn |
| `LLM_ERROR` | Provider chain failed |

---

## 8. Security & Auth

| Layer | Implementation |
| :--- | :--- |
| 🔑 **Passwords** | Argon2 via `pwdlib`; never logged |
| 🎫 **Tokens** | HS256 JWTs, bearer header; frontend stores token in `localStorage`; no cookies |
| 🔐 **MCP auth** | Per-user bearer middleware; no `user_id` tool arg |
| 🚧 **Tenant isolation** | All cart/order/chat/confirmation queries filter `user_id`; cross-user access returns 404 |
| 🌐 **CORS** | `CORS_ORIGINS` exact origins + `CORS_ORIGIN_REGEX` for Vercel previews |
| 💉 **Injection safety** | Sanitize restaurant descriptions at seed + response boundary; no tool accepts address override |
| 🤫 **Secrets** | Only Render/Vercel dashboards; `.env*` gitignored; `.env.example` placeholders only |
| 🧾 **Logging** | Structured key=value logs without tokens/prompts; LLM cost tracked per turn |

---

## 9. Deployment Topology

```mermaid
flowchart LR
    Browser["🌐 Browser<br/>Incognito / Mobile"] -->|HTTPS| Vercel["☁️ Vercel<br/>React + Vite static SPA<br/>Root: frontend<br/>rewrites → index.html"]
    Vercel -->|REST + SSE<br/>VITE_API_BASE_URL| Render["⚙️ Render<br/>FastAPI · Root: repo root<br/>build: root requirements.txt<br/>start: cd backend && uvicorn"]
    Render -->|asyncpg TLS| Neon[("Neon Postgres")]
    Render -->|HTTPS| LLM["Gemini API<br/>Z.AI fallback"]
    MCPClient["🤖 MCP Client<br/>Claude / Cursor / Inspector"] -->|Bearer JWT| Render
```

| Platform | Settings |
| :--- | :--- |
| 🟢 **Render** | Root Directory `.`; Build `pip install --upgrade pip && pip install -r requirements.txt`; Start `cd backend && alembic upgrade head && python -m app.seed --if-empty && uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers`; Health `/api/health`; `PYTHON_VERSION=3.12.6`; `CORS_ORIGINS` includes Vercel production URL; `CORS_ORIGIN_REGEX=https://.*\.vercel\.app` |
| 🔵 **Vercel** | Root Directory `frontend`; Framework Vite; Install `npm ci`; Build `npm run build`; Output `dist`; Node `22.x`; env `VITE_API_BASE_URL=https://twiggy-genie-evth.onrender.com` |
| 🟣 **Neon** | `DATABASE_URL` normalized to `postgresql+asyncpg://`; SSL normalized; Supabase pooler disables statement cache |

> [!NOTE]
> Free-tier Render services cold-start after idle; hit `/api/health` before demos. Vercel bakes `VITE_API_BASE_URL` at build time, so redeploy after changing it.

---

## 10. Testing & Evals

| Suite | Location | Result |
| :--- | :--- | :---: |
| 🧪 **Backend pytest** | `backend/tests/` | ✅ **59 passed** (5 live excluded by default) |
| 🎨 **Frontend Vitest** | `frontend/tests/` | ✅ **49 passed** (10 files) |
| 🧹 **TypeScript** | `frontend` | ✅ clean |
| 📦 **Production build** | `frontend` | ✅ clean |
| 🤖 **Eval harness** | `backend/evals/run_evals.py` | ✅ 40-intent live run **40/40** |
| 🧩 **Edge intents 41–44** | `backend/evals/intents.json` | ✅ **4/4** local QA |

### Backend test coverage

- **Unit:** sanitizer, allergen synonyms, diet matrix, orderable errors, ETA formula, keyword query terms, status boundaries/cancel override, yes-gate, cart-replace intent, ETA/exclusion/full-meal/unknown-cuisine helpers, assistant switch-question detection, parallel tool-call accumulation + thought_signature, provider fallback/retry, tool schemas.
- **Integration:** health, eval token, signup/login/profile purge, JWT expiry, auth/error shapes, catalog filters/ETA/sanitization/closed/exclusions/unknown cuisine, cart flow/guardrails, preview/place/status/cancel/expiry/stale/used/over-budget, closed restaurant preview/place, SSE terminal + disconnect, agent loop scripted-provider (multi-turn edits, yes gate, duplicate-add block, additive replace guard, explicit switch, exact-ETA guards, negative/full-meal guards, unknown cuisine, pending bare-yes switch, premature place, clarification, over-budget, LLM error, abort), MCP real uvicorn + official client (8 tools, full flow, user isolation).
- **Live tests (marked):** real LLM keys, live Render smoke.

### Eval results (2026-12-22 live Render, commit `d51db8d`)

| Metric | Baseline (25) | Final (40) |
| :--- | :---: | :---: |
| Task success | 24 / 25 (96.0%) | **40 / 40 (100.0%)** |
| Constraint violations | 0 | **0** |
| Avg tool calls / intent | 4.12 | **3.83** |
| Latency avg / p95 | 21.1s / 81.7s | **21.2s / 56.6s** |
| Cost | $0.00 | **$0.00** |

Artifacts: `backend/evals/results/2026-12-22-{baseline,final}.{json,md}`. Edge intents 41–44 (unknown Western cuisine+alternatives, exact 15-min ETA, negative exclusions, whole-lunch-not-snack) added after the live run; local QA 4/4.

---

## 11. Trade-offs & Decisions

| Decision | Why |
| :--- | :--- |
| 🐘 **Postgres only (Neon), no SQLite** | Uses arrays, JSONB, UUID, numeric locking; tests run against real Postgres eval-user namespace |
| 💸 **Flat ₹0 delivery fee** | Keeps “under ₹X” totals unambiguous; configurable |
| 📍 **No geocoding** | Profile uses city-center coordinates + optional lat/lng; deterministic eval behavior, no external geocoder |
| 🕒 **`open_hours` informational** | Dataset has fixed `is_open`; time-gating would make tests flaky |
| 🎬 **Compressed timestamp lifecycle simulator** | Demoable live tracking; restart/reconnect safe with zero workers |
| 🧩 **Stateless MCP + persisted chat** | Avoids Render session affinity; pending actions persisted in Postgres |
| 🛠️ **Shared tool executor** | Guarantees REST, MCP, and agent behavior cannot diverge |
| 🛡️ **Gate in code** | LLM can propose tools, but server enforces confirmation, budget, cart, ETA, exclusion, cuisine, and safety rules |
| 🔁 **Idempotent/atomic mutations** | Row locks, conditional confirmation consumption, upsert-based seed |
| 🤖 **Gemini primary + Z.AI fallback** | Free-tier friendly; env-configurable without code changes; thought signatures preserved |
| 🧼 **Sanitized history** | Chat history replays assistant/user text only; traces stored for UI; pending state injected from server |
| 🎨 **Custom CSS design system** | No UI library bloat; full control over theme transition, responsive drawers, accessibility |
| 🧪 **Scripted tests + live evals** | Deterministic guardrails + real-LLM end-to-end verification |

### Known limitations

- **G2 preference memory** (“your usual…”): not implemented.
- **Bonus features** (voice, Hinglish, group ordering, weather/time suggestions): not implemented.
- Render free tier cold starts after idle; Z.AI fallback occasionally rate-limits.
- Agent relies on deterministic guardrails for hard constraints; LLM phrasing can still vary.

---

## 12. Walkthrough Notes

<details>
<summary><b>Why the confirmation id lives in code</b></summary>

An LLM, MCP client, or injected restaurant text must never be able to place an order without a server-issued, user-bound, cart-hash-bound, expiring, single-use token. It is persisted in `order_confirmations`, consumed conditionally under `FOR UPDATE`, and checked in the shared order service used by REST, MCP, and the agent. It survives restarts.

</details>

<details>
<summary><b>How the agent decides to ask vs act</b></summary>

- Ambiguous requests → one `ask_clarification` question, ending the turn.
- Clear ordering requests → pick best compatible dish(es) or closest substitute, add, preview.
- Preview always ends the turn and waits for explicit “yes”.
- Explicit-yes detection is an allowlist; negations and modification words reject it.
- The loop blocks premature/mismatched `place_order`, duplicate cart edits on yes, and silent cart replacement.

</details>

<details>
<summary><b>Eval failure → fix story</b></summary>

On the first harness runs:
- Intent 1 (“order something spicy under 300 … arrives in 30 minutes”) searched but asked “Would you like me to add it?” instead of acting.
- Intent 5 (“order 10 paneer biryanis”, Pune) looped through 8 discovery calls because Pune has no biryani restaurants.

Fixes:
1. Prompt rules now act on ordering requests: pick best compatible dish or closest substitute, add requested quantity, preview; preview is the confirmation step.
2. Preview turns append a deterministic summary to assistant text/history.
3. Discovery (`search_restaurants`/`get_menu`) capped at 4 calls/turn with `EXPLORATION_LIMIT_REACHED`.
4. Added strict guardrails for cart replace, exact ETA, negative constraints, full-meal intent, and unknown cuisines — with friendly frontend cards.
5. Added regression tests and edge evals 41–44; full backend suite 59 passed and final live eval 40/40.

</details>

<details>
<summary><b>Provider caveat</b></summary>

Gemini function-call turns require echoing `extra_content.google.thought_signature`; fixed in `provider.py`/`loop.py`. Z.AI thinking is disabled to avoid empty content and high latency. Provider chain retries transient failures before falling back only if no chunk was emitted.

</details>

<details>
<summary><b>Frontend theme transition</b></summary>

The light/dark toggle expands a clip-path ink circle from the exact toggle button, layered with GPU transform ripples and subtle floating food icons. The theme swaps only after `transitionend` confirms full coverage, then the ink releases with a short fade. Saved preference, OS theme following, cross-tab storage sync, pre-paint script, and reduced-motion instant switching are all supported.

</details>

---

<div align="center">

**Twiggy Genie · Architecture snapshot · December 2026**

[⬆️ Back to top](#️-twiggy-genie--architecture) · [📖 README](./README.md) · [🚀 Live App](https://twiggy-genie-ak.vercel.app)

</div>
