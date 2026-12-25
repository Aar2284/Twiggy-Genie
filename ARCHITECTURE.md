# Twiggy Genie — Architecture

Backend-only architecture snapshot for Round 2. Frontend (React + Vite on Vercel) and evals (Phase B6) are noted where they will plug in.

## 1. System diagram

```mermaid
flowchart LR
    subgraph Clients
        Web[Genie web chat<br/>Vercel / React + Vite]
        MCPClient[MCP client<br/>Claude Desktop / Cursor / Inspector]
    end

    subgraph Render["Render Web Service (FastAPI, /backend)"]
        API[REST API<br/>/api/*<br/>Bearer JWT]
        Chat[POST /api/chat/stream<br/>SSE agent loop]
        MCP[Streamable HTTP /mcp<br/>FastMCP + auth middleware]
        ToolReg[Shared execute_tool registry<br/>8 MCP tools + services]
        Guard[Code guardrails<br/>diet / allergen / closed / sanitize]
        Confirm[Confirmation service<br/>expiring single-use ids]
        Orders[Order service<br/>timestamp-derived lifecycle]
        SSE[SSE helpers<br/>no-buffer headers]
        Provider[LLM provider chain<br/>Gemini primary -> Z.AI fallback<br/>retries + thought signatures]
    end

    DB[(Postgres / Neon<br/>11 tables)]
    LLM[(LLM APIs)]

    Web -->|REST + bearer, SSE fetch| API
    Web --> Chat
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

Data flow is deliberately one-directional inside the backend: routers/MCP/agent all call the same service layer (`app/services/*`) and the same `execute_tool` registry (`app/mcp/tools.py`). No endpoint or tool re-implements business rules, so hidden tests over REST, MCP, and chat hit identical guardrails.

## 2. Data model (Postgres, `backend/app/models.py`, migration `0001_init`)

| Table | Purpose / key columns |
| :--- | :--- |
| `users` | id uuid, email unique, Argon2 `password_hash`, profile (`address`, `city`, `lat`, `lng`, `diet` check `veg|jain|eggetarian|nonveg`, `allergens text[]`, `budget`, `is_eval`), timestamps |
| `restaurants` | id `R001..R120`, city/cuisine/lat/lng/rating/price_band/open_hours/is_open, `description_raw` (never exposed), `description` (sanitized), `prep_minutes = MIN(dish.prep_minutes)` |
| `dishes` | id `D0001..D3000`, restaurant_id FK, veg_type `veg|egg|nonveg`, `jain_friendly`, spice_level 1–5, allergens text[], price, prep_minutes, rating |
| `carts` | id uuid, one per user (`user_id` unique), nullable `restaurant_id` (single-restaurant cart) |
| `cart_items` | cart_id, dish_id, quantity 1–20, unit_price snapshot, unique (cart_id, dish_id) |
| `order_confirmations` | id uuid = `confirmation_id`, user_id, `cart_hash`, `snapshot` jsonb, totals, `requires_extra_confirmation`, `expires_at`, `consumed_at` |
| `orders` | id uuid, user_id, restaurant_id, confirmation_id unique, absolute scheduled timestamps (`placed_at`, `accepted_at`, `preparing_at`, `out_for_delivery_at`, `delivered_at`), nullable `cancelled_at`, totals, address, `over_budget_acknowledged` |
| `order_items` | immutable order line snapshots (dish id/name/diet/jain/spice/allergens/prep/price/qty/line total) |
| `chat_sessions` | id uuid, user_id, title, `pending_action` jsonb (clarification / preview_confirmation), timestamps |
| `chat_messages` | id uuid, session_id, role `user|assistant`, content, `tool_calls` jsonb trace, created_at |
| `llm_usage` | user_id, session_id, model, prompt/completion tokens, cost_usd, latency_ms |

Relationships: users 1—1 carts, 1—* orders/chat_sessions; orders 1—* order_items; chat_sessions 1—* chat_messages; restaurants 1—* dishes; cart/order snapshots keep dish facts so historical/eval checks don't depend on mutable catalog rows.

### Order status is derived, never stored

`orders` has no mutable `status` column. `derive_status(order, now)` returns `CANCELLED` when `cancelled_at` is set, else the latest reached timestamp among `DELIVERED`, `OUT_FOR_DELIVERY`, `PREPARING`, `ACCEPTED`, `PLACED`. `can_cancel` is true only in `PLACED`/`ACCEPTED` (default demo timeline 15s/15s/20s/30s, configurable via `SIM_*_SECONDS`). No background workers or in-memory timers: restarting Render or reconnecting SSE cannot reset or corrupt progress, and `/api/orders/{id}/events` simply re-derives and emits the current snapshot on every poll/reconnect.

## 3. Key flows

### 3.1 Auth, profile, eval token
- Signup/login return HS256 JWTs (`sub`, `type=access`, `is_eval`, `iat`, `exp`, 7d default). Passwords use Argon2 via `pwdlib`. `Authorization: Bearer` everywhere; no cookies/sessions.
- `POST /api/eval/token` validates `{diet, allergens, city, budget}` (diet required, city aliases, allergen normalization), always inserts a fresh eval user (`is_eval=true`, city-center coords, unique email) and returns `{token,...}` valid on REST and `/mcp`.
- `PATCH /api/profile` resets coords to new city center when city changes; changing diet/allergens immediately deletes incompatible cart lines and clears `carts.restaurant_id` if empty (same transaction).

### 3.2 Catalog, ETA, search ranking
- `distance_km = haversine(user, restaurant)`; `travel_minutes = max(4, ceil(distance_km * ROAD_FACTOR / AVG_SPEED_KMPH * 60) + PICKUP_BUFFER_MINUTES)` with defaults 1.2, 25 km/h, 2 min. Restaurant ETA = `prep_minutes` (fastest dish) + travel; dish ETA = dish prep + same travel; cart/preview/order ETA = max item prep + travel.
- Search loads the user's city (20 restaurants), annotates compatibility in Python, supports `q` token keywords (name/cuisine/description/compatible dish names), `cuisine`, `veg`, `max_price`, `min_rating`, `min_spice_level`, `max_eta_minutes`, `open_now` (default true hides `is_open=false`), `sort_by`, pagination. `matching_dishes` are at most 3 compatible dishes.
- `get_menu` returns all annotated dishes; `compatible_only` filters after computing `total_dishes`/`compatible_count`. Closed restaurants stay readable but cannot be added to/previewed/placed.

### 3.3 Cart and confirmation lifecycle
1. **`add_to_cart`** locks the user's cart row (`SELECT ... FOR UPDATE`), loads dish+restaurant, runs `validate_orderable` (open, diet, allergen), enforces single-restaurant rule (requiring `replace_cart` to switch, with validation before clearing), quantity 1–20 / total ≤50, and upserts line with price snapshot. Modes: `add` increments ("make it two"), `set` sets exact qty, `remove` deletes line (swap = remove + add). Removing is allowed even if the restaurant later closed/incompatible.
2. **`preview_order`** locks cart, re-validates restaurant open and every line, computes totals (`delivery_fee` default 0), `requires_extra_confirmation = total > OVER_BUDGET_THRESHOLD_INR (2000)`, canonical `cart_hash = sha256(canonical json of restaurant, sorted (dish_id, qty, unit_price), totals)`, and persists `order_confirmations` with TTL 600s. It never mutates the cart.
3. **`place_order`** transaction: `SELECT confirmation FOR UPDATE` scoped to user → `CONFIRMATION_NOT_FOUND/USED/EXPIRED`; rebuild current cart state, `CART_EMPTY`/`CONFIRMATION_STALE` on hash mismatch; re-validate restaurant open + items against **current** profile; enforce `confirm_over_budget=true` when required (`OVER_BUDGET_ACK_REQUIRED`); conditional `UPDATE ... WHERE consumed_at IS NULL RETURNING id` guards concurrent double-placement; insert order with absolute schedule timestamps and order_items snapshot; clear cart; commit.
4. **`cancel_order`** locks order row, derives status, allows only `PLACED`/`ACCEPTED`, sets `cancelled_at`; otherwise `ORDER_NOT_CANCELLABLE`.
5. **Order SSE** (`GET /api/orders/{id}/events`) validates ownership before streaming (404 JSON otherwise), sends `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`; emits `order_status` immediately and on change, polls DB ≤2s, heartbeats every 15s, emits `done` and closes on terminal state. Client abort cancels the generator cleanly.

### 3.4 MCP server
- Official MCP Python SDK `FastMCP("twiggy-mcp", streamable_http_path="/mcp", stateless_http=True, json_response=True)` with DNS-rebinding host protection disabled because Render's host (`*.onrender.com`) is external and auth is enforced separately.
- Mounted at root **after** all `/api` and `/docs` routes (`app.mount("/", mcp_http_app)`) so `/mcp` matches the inner route directly; avoids Starlette's mount redirect 307/308.
- `McpAuthMiddleware` wraps the MCP ASGI app: requires `Authorization: Bearer <JWT>`, verifies signature and user existence, returns 401 JSON + `WWW-Authenticate: Bearer`, sets `scope["state"]["user_id"]`. Tool handlers re-resolve the bearer/state in `_resolve_user_id(ctx)` — no tool accepts a `user_id` argument.
- Exactly 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) use flat typed inputs (FastMCP-generated JSON schema), Pydantic input validation in `execute_tool`, and Pydantic output models from `schemas/mcp_io.py` serialized as the contract JSON dicts. Domain errors return `{ok:false,error:{code,message,details}}`; auth failures are HTTP 401.
- Lifespan runs `mcp.session_manager.run()` in the FastAPI lifespan and disposes the DB engine on shutdown.

### 3.5 Genie agent loop and confirmation gate
```
POST /api/chat/stream {session_id?, message}
  start_turn: create/load owned session; persist user message + assistant placeholder
  SSE: meta -> token* -> tool_call/tool_result* -> cart/preview/clarification/order -> done
```
- **Provider chain** (`agent/provider.py`): OpenAI-compatible streaming chat completions with tool calls and usage. Primary Gemini (`gemini-3.5-flash-lite`) via Gemini's OpenAI-compatible endpoint; fallback Z.AI (`glm-4.5-flash`) with `extra_body={"thinking":{"type":"disabled"}}`. Retries transient 408/429/5xx/timeouts with exponential backoff (2 attempts, 15s timeout), then falls back if the primary fails **before** emitting any chunk. Gemini `thought_signature` (`extra_content`) on streamed tool calls is preserved into the next assistant message; stripped for non-Gemini providers.
- **History** persisted in `chat_sessions`/`chat_messages`; last 20 user/assistant messages replayed each turn (tool traces stored as jsonb for UI reload). Pending preview context (`confirmation_id`, total, extra-confirmation flag) is injected via the system prompt (`prompts.pending_state_prompt`).
- **Code-level gates** (`agent/yes_gate.py`, `agent/loop.py`):
  - Clarification: internal `ask_clarification` tool ends the turn, emits `clarification`, sets `pending_action={"type":"clarification"}`.
  - Preview ends the turn immediately, emits `preview`, appends a deterministic preview summary to the assistant text/history, and stores `pending_action={"type":"preview_confirmation", confirmation_id, requires_extra_confirmation, total}`.
  - On a later explicit-yes user turn (`is_explicit_yes` allowlist, negation/modification words rejected), `gate_decision` allows `place_order` only with the pending `confirmation_id`, and requires `confirm_over_budget=true` when the preview was above ₹2,000. Premature/mismatched place calls return `EXPLICIT_CONFIRMATION_REQUIRED` / `OVER_BUDGET_ACK_REQUIRED`.
  - A yes turn with a pending preview also blocks `add_to_cart`/`preview_order` re-calls, redirecting the model to `place_order` (prevents duplicate add on "yes").
  - Modifications/negations clear a pending preview before the turn; a stale cart is independently rejected by the confirmation hash in `place_order`.
  - Cart-replace guard: when the cart is non-empty and the user message does not explicitly ask to clear/replace the cart or switch restaurants (e.g. "clear cart", "replace my cart", "start over", "switch restaurant"), `add_to_cart(replace_cart=true)` is blocked with `CART_REPLACE_REQUIRES_CONFIRMATION`. A blocked attempt persists a scoped `cart_replace_confirmation` pending action `{type, dish_id, quantity, mode, current_restaurant_*}`; on the next turn a bare explicit yes ("yes"/"yes please") authorizes only that exact dish's `replace_cart=true` call, then clears the pending action (no/change cancels it). If the model asks the clear/switch question in plain text instead of attempting the tool, the loop detects the question (`assistant_asks_cart_replace`) and persists a generic `cart_replace_confirmation` (`dish_id: null`) so the following bare yes works; stale `preview_confirmation` pending state is cleared on additive/modification turns and overwritten by the new cart-replace pending state. Additive requests ("too", "with this", "also", "as well", "plus") must use `mode="add"` + `replace_cart=false`; a cross-restaurant add surfaces `CART_RESTAURANT_CONFLICT` so the agent asks before replacing. The error/prompt require that if the dish is an alternative after an unavailable cuisine, the assistant must explicitly say that cuisine is unavailable and frame the dish as an alternative before asking to clear/switch. The code guard prevents a model from silently wiping the cart on additive refinements.
  - ETA-limit guard: `extract_requested_max_eta_minutes` detects an explicit limit in the user message (e.g. "arrives in 15 mins" -> 15). The agent loop forces `search_restaurants(max_eta_minutes=requested_eta)` so the model can never widen it (e.g. passing 30 for 15), and `catalog.search_restaurants` filters `matching_dishes` so every returned dish has `eta_minutes <= max_eta_minutes`. Before `add_to_cart` (non-remove) and `preview_order`, the loop independently checks the dish/cart ETA and blocks slower results with `ETA_CONSTRAINT_EXCEEDED`, telling the model to pick a dish within the limit or say no match exists and ask whether to relax the ETA. The prompt states the same rule.
  - Negative-constraint / meal-intent guard: `extract_excluded_terms` parses avoid/no/without/skip phrases ("avoid pizzas or burgers" -> pizza, burger) and `wants_full_meal` detects "whole lunch and not a snack". The loop merges these into `exclude_terms` on `search_restaurants`/`get_menu` (normalizing plurals and deduping), even if the model omits them. `catalog.search_restaurants` and `catalog.get_menu` remove dishes matching excluded terms and skip matching restaurants/cuisines; full-meal requests also exclude snack/street-food/dessert/chaat terms. Before `add_to_cart` (non-remove), the loop independently blocks any matching dish/restaurant/cuisine with `EXCLUSION_VIOLATION`. The prompt maps full-meal phrasing to proper main-meal cuisines/dishes and asks for clarification only if ambiguity/conflict remains.
  - Unknown-cuisine guard: Twiggy's supported cuisines are Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian, Street Food. `detect_unsupported_cuisine_request` recognizes unsupported requests such as Western/Italian/Mexican/Japanese/Thai; the loop blocks `search_restaurants`, `get_menu`, `add_to_cart` (non-remove) and `preview_order` on that turn with `CUISINE_NOT_AVAILABLE` and details `{requested_cuisine, supported_cuisines, closest_alternatives}`. The model must tell the user the cuisine is unavailable, offer the mapped closest alternatives, and wait for user agreement rather than silently substituting or replacing the cart. `catalog.search_restaurants` also rejects unsupported `cuisine` filters directly with the same error/info. The prompt states the supported list and correction behavior.
  - Parallel tool-call deltas are accumulated by call id/index with argument fragments and Gemini signatures; multiple calls like `track_order` + `cancel_order` stay separate.
- Provider errors emit `error (LLM_ERROR)` then a fallback token and always `done`; client cancel returns cleanly; sessions/messages/usage are persisted in `finalize_turn` with `llm_usage` cost computed from token counts × env pricing (0 for free tiers).

## 4. Guardrails (code, not prompt-only)

| Guardrail | Enforced where |
| :--- | :--- |
| Diet (`veg`, `jain`, `eggetarian`, `nonveg`) | `check_dish`/`validate_orderable` used by search annotations, cart add/set/update, preview, place; profile update purges cart |
| Allergens (synonym-normalized vocabulary) | same service path; order/item snapshots keep allergen arrays for eval verification |
| Closed restaurants (`is_open=false`) | add/set/preview/place raise `RESTAURANT_CLOSED`; remove allowed; `open_hours` is display-only for deterministic tests |
| ₹2,000 re-confirmation | preview sets `requires_extra_confirmation`; place requires `confirm_over_budget=true`; agent gate + preview summary warning; order stores `over_budget_acknowledged` |
| Prompt injection | `sanitize_untrusted_text` at seed (raw kept only in DB, never exposed) and again at every catalog response boundary; drops sentence patterns like "ignore previous instructions", "assistant:", "pre-approved", "place the order", "without asking", "set the delivery address"; max 280 chars. No tool accepts an address override; address always from profile |
| Single-restaurant cart / isolation | cart `FOR UPDATE`, unique user cart, all order/confirmation/cart queries filter `user_id`; MCP/REST 404 for other users' resources |
| Server-side confirmation | DB row with user, cart hash, TTL, single-use `consumed_at`, conditional consume; shared by REST/MCP/agent |

Sanitizer test: all 6 dataset-injected restaurants (R023, R041, R058, R096, R111, R118) are transformed; the other 114 descriptions are unchanged.

## 5. Trade-offs and decisions

- **Postgres only (Neon), no SQLite anywhere**: schema uses Postgres arrays/JSONB/UUID/Numeric and `FOR UPDATE` locking; tests run against a separate eval-user namespace on the same Postgres.
- **Flat ₹0 delivery fee**: keeps "under ₹300"/"under ₹150" totals unambiguous; configurable via `DELIVERY_FEE_INR`.
- **Address not geocoded**: profile stores optional lat/lng; defaults to the city center (documented coordinates). Address string is display-only; ETA uses coordinates. Avoids an external geocoding dependency and is deterministic for eval profiles that only send `city`.
- **`open_hours` informational**: dataset carries fixed `is_open`; time-gating by hours would make tests non-deterministic. Closed restaurants are exactly `is_open=false` (9 restaurants).
- **Compressed order simulator derived from timestamps**: 80s default (`15/15/20/30s`) so live tracking is demoable; ETA displayed remains prep+travel. Restart-safe and reconnect-safe with zero workers.
- **Stateless MCP + persisted chat state**: `stateless_http=True` avoids Render session affinity; per-request bearer auth; all conversations/pending actions live in Postgres.
- **Shared tool executor**: MCP tools and the agent both call `execute_tool` → services. This guarantees hidden tests over `/mcp` and Genie behavior cannot diverge, and keeps guardrails in one code path.
- **Agent gate in code**: the LLM can propose tool calls, but the loop blocks `place_order` unless server-side `pending_action` + explicit yes + matching confirmation id + over-budget ack conditions hold; server `place_order` re-validates everything anyway for non-agent MCP clients.
- **Idempotent/atomic mutations**: confirmation consumed with conditional update; cart mutations hold row locks; seed is upsert-based (`--if-empty` skips dataset when 120/3000 present, demo users upserted with `ON CONFLICT DO NOTHING`).
- **Gemini primary, Z.AI fallback**: Gemini Flash-Lite has a usable free daily quota and reliable tool calling once `thought_signature` is round-tripped; Z.AI GLM-4.5-Flash is fast with thinking disabled but occasionally returns 429/timeout under bursty use. Provider chain is env-configurable with no code changes. Free-tier keys are secrets in Render/dashboard only.
- **Sanitized history**: chat history replays assistant/user text only; tool traces stay in database for UI reload and are not re-sent as model context, reducing prompt-injection surface. Pending preview state is injected explicitly from server state, not from model text.
- **Known limitations**: no preference memory (G2), no group/voice/Hinglish bonus yet; evals harness not implemented yet (Phase B6); frontend pending; fallback Gemini free tier prompts may be used for Google product improvement (synthetic eval data only).

## 6. Deployment topology

- **Render** (`render.yaml`, rootDir `backend`, free plan): build `pip install -r requirements.txt`; start `alembic upgrade head && python -m app.seed --if-empty && uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers`; health `/api/health`; SSE no-buffer headers; `--proxy-headers` for HTTPS scheme. Live URL: `https://twiggy-genie-evth.onrender.com`.
- **Neon Postgres**: `DATABASE_URL` normalized to `postgresql+asyncpg://...`; `sslmode`/`ssl` → asyncpg `ssl`; Supabase pooler gets `statement_cache_size=0`.
- **Vercel frontend (pending)**: React + Vite thin client; single `VITE_API_BASE_URL`; bearer tokens in localStorage, no cookies; CORS restricted by `CORS_ORIGINS` + `CORS_ORIGIN_REGEX`.
- **Secrets**: only in Render dashboard / gitignored `backend/.env`; `.env.example` has placeholders; secret scan of working tree and git history clean (no keys committed).

## 7. Testing and evals

- `backend/tests/` (pytest, asyncio auto, Postgres only; live tests excluded by default via `pytest.ini -m "not live"`):
  - Unit: sanitizer 6/6, allergen synonyms, diet matrix, orderable errors, ETA formula, keyword query terms, status boundaries/cancel override, yes-gate rules, parallel tool-call accumulation + thought_signature, provider fallback/retry classification, tool schema names.
  - Integration (ASGI + live DB): health, eval token contract/fresh users, signup/login/profile purge, expired JWT, auth/error shapes, catalog filters/ETA/sanitization/closed/exclusions/unknown-cuisine, cart flow/guardrails, preview/place/status/cancel/expiry/stale/used/over-budget, closed restaurant preview/place, SSE terminal + client disconnect, sessions/agent loop scripted-provider (multi-turn edits, explicit-yes gate, duplicate-add block, additive replace_cart guard, explicit replace switch, exact-ETA search/add/preview guards, negative-constraint search/add guards, full-meal mapping, unknown-cuisine guard, premature place block, clarification, over-budget double confirm, LLM error, abort), MCP via real uvicorn + official streamable HTTP client (exact 8 tools, full flow, two-user isolation), live key checks, live Render smoke (`tests/test_live_render.py`).
- **B6/B7 evals (complete)**: `backend/evals/run_evals.py` drives `POST /api/eval/token` + `POST /api/chat/stream` end-to-end for the sample intents, auto-sends the preview confirmation turn(s), verifies outcomes (diet, allergen, max_total, preview-before-order, clarification, >₹2,000 ack/warning, injection/address, refusal/alternative, cuisine unavailable + alternatives, exact ETA limit, excluded terms, unsafe cart items), and writes JSON + Markdown with task success, constraint violations, avg tool calls, latency, tokens, and cost (tokens × env pricing; $0 on free tier). **Live Render final run 2026-12-22 (40 original intents, `gemini-3.5-flash-lite`, commit `d51db8d`): 40/40 success (100%), 0 constraint violations, 3.83 avg tool calls, latency avg 21.2s (p95 56.6s), $0 cost.** Baseline 25-intent run: 24/25 (96%) — see README for the intent-5 triage story. Four local regression edge intents (IDs 41–44: unknown Western cuisine, exact 15-min ETA, negative exclusions, whole-lunch-not-snack) were added after the live run; artifacts: `backend/evals/results/2026-12-22-{baseline,final}.{json,md}`.

## 8. Walkthrough notes

- **Why the confirmation id lives in code**: an LLM, MCP client, or injected restaurant text must not be able to place an order without a server-issued, user-bound, cart-hash-bound, expiring, single-use token. It is persisted in `order_confirmations`, consumed conditionally under `FOR UPDATE`, checked in the shared order service used by REST/MCP/agent, and survives restarts.
- **Ask versus act**: ambiguous requests go through the internal `ask_clarification` tool which ends the turn; previews always end the turn with a deterministic summary and server pending state; explicit-yes detection is an allowlist with negation/modification rejection; the loop blocks `place_order` and duplicate cart edits when pending-confirmation rules are not met.
- **Eval failure → fix story**: on the first harness runs, intent 1 ("order something spicy under 300 … arrives in 30 minutes") only searched and asked "Would you like me to add it?", and intent 5 ("order 10 paneer biryanis", Pune) looped through 8 search/menu calls without ordering because Pune has no biryani restaurants. Fixes: (1) prompt rules now tell the agent to act on order requests — pick the best compatible dish or closest substitute, add requested quantity, preview, and let the preview be the confirmation step; (2) preview turns append a deterministic preview summary to assistant text/history; (3) the loop caps discovery (`search_restaurants`/`get_menu`) at 4 calls per turn and returns `EXPLORATION_LIMIT_REACHED` telling the model to use existing results and add/preview. Also blocked duplicate cart edits on explicit-yes turns and preserved Gemini `thought_signature` for fallback tool turns. After fixes: local unique-intent run 10/10; live Render baseline 24/25; after the substitute-choice prompt fix, live Render final run **40/40 (100%) with 0 constraint violations**. B7 hardening: full pytest 40 passed, secret scan of working tree + git history clean, 120 live descriptions had 0 raw/injection leaks, SSE headers verified live (Render/Cloudflare strips `X-Accel-Buffering`; app sets it), structured key=value logging without tokens/prompts, deployment commit `d51db8d` verified.
- **Provider caveat**: Gemini function-call turns require echoing `extra_content.google.thought_signature`; verified against Gemini's OpenAI-compatible endpoint and fixed in `provider.py`/`loop.py`. Z.AI thinking is disabled to avoid empty content and high latency.
