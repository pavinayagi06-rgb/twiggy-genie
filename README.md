# Twiggy Genie — AI Food Ordering Agent

Complete MCP-powered AI food ordering agent built on the official Twiggy Genie dataset (`R001`–`R120` restaurants, `D0001`–`D3000` dishes, `40` sample intents).

## Architecture

```
React Frontend (Vite)
        │  REST + SSE streaming
        ▼
FastAPI Backend (`backend/main.py`)
  ├── Twiggy Commerce REST API ──► CommerceService (`backend/commerce_service.py`) ──► MongoDB
  └── Twiggy Genie AI Agent (`backend/agent/`)
        ├── Gemini API (`google-genai`) tool-calling (when GEMINI_API_KEY is set)
        ├── Deterministic MCP Policy Engine fallback (when GEMINI_API_KEY is omitted)
        └── Official MCP Python SDK stdio Client (`backend/mcp_client.py`)
                  │  MCP stdio protocol
                  ▼
        Official MCP Server (`backend/mcp_server.py`)
          Exact 8 tools:
            1. search_restaurants
            2. get_menu
            3. add_to_cart
            4. view_cart
            5. preview_order
            6. place_order
            7. track_order
            8. cancel_order
                  │
                  ▼
        CommerceService + Hard Safety Guardrails (`backend/safety.py`)
                  │
                  ▼
        MongoDB (`restaurants`, `dishes`, `users`, `carts`, `confirmations`, `orders`)
```

> The AI agent **never** directly mutates commerce MongoDB collections. Conversation memory lives separately in `agent_conversations`, and every restaurant, menu, cart, preview, order, tracking, and cancellation operation flows through the real MCP stdio server.

## Hard Backend Safety Guardrails

Implemented deterministically in `backend/safety.py` and `backend/commerce_service.py`:

- Blocks dishes containing any user allergen (plus dish-name safety cross-checks for shellfish/peanut/egg).
- Enforces dietary compatibility (`veg`, `egg`, `nonveg`, and strict `jain_friendly` for Jain profiles).
- Refuses orders from closed restaurants (`is_open: false`, e.g. `R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`).
- Enforces profile budget and per-request spending limits.
- Requires explicit additional confirmation (`high_value_confirmed: true`) whenever order total exceeds **₹2,000**.
- Never places an order without a valid, unexpired, user-bound, cart-version-bound `confirmation_id` from `preview_order`.
- Invalidates pending confirmation IDs whenever the cart or user profile changes.
- Prevents cross-user cart, confirmation, and order access.
- Strips and flags prompt injections embedded in restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).

## Voice Chat (Speech-to-Text & Text-to-Speech)

- Powered by browser-native **Web Speech API** (`SpeechRecognition` / `webkitSpeechRecognition` + `window.speechSynthesis`) — zero API keys exposed in frontend code.
- Microphone button beside the chat input with pulsing recording status, animated waveform indicator, live interim transcript, processing state, and playback controls (**Pause/Resume**, **Stop**, per-message **Listen/Stop**).
- Switch cleanly between **Voice** and **Text** chat modes in the header; select language (`en-IN`, `en-US`, `en-GB`), speech rate, preferred voice, and **Auto-send** toggle.
- Graceful fallback banner when a browser lacks Speech Recognition support (e.g., Firefox or headless environments), keeping Text chat and TTS playback fully usable.
- Voice orders go through the **exact same MCP tools and backend safety guardrails** — orders are never placed without explicit confirmation.

## Local Setup & Run

### 1. Start MongoDB
```bash
docker run -d --name twiggy-mongo -p 127.0.0.1:27017:27017 -v twiggy_mongo_data:/data/db mongo:7
```

### 2. Configure Environment
```bash
cp .env.example .env
# Optional: set GEMINI_API_KEY in .env to enable live Gemini tool calling
```

### 3. Install Backend Dependencies & Seed Official Dataset
```bash
pip install -r requirements.txt
python scripts/seed_db.py --force
```

### 4. Start FastAPI Backend
```bash
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```

### 5. Start React Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

## Running Tests & Eval

Run all unit, MCP stdio, guardrail, multi-turn, and 40-intent end-to-end tests:
```bash
pytest -v
```

Run the formatted 40-intent evaluation report:
```bash
python scripts/run_eval.py
```

## Standalone MCP Server

You can run or inspect the MCP server directly over stdio:
```bash
python -m backend.mcp_server
```

## Deployment Preparation

- `Dockerfile.backend` + `docker-compose.yml` are included for containerized MongoDB + FastAPI deployment.
- Frontend builds cleanly to static assets with `cd frontend && npm run build` (`dist/`).
- Set production secrets (`MONGODB_URI`, `GEMINI_API_KEY`, `API_SECRET`, `ALLOW_ORIGINS`) via environment variables — never commit `.env` or expose API keys to `frontend/`.
