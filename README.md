# The Sentinel Link

A runnable, real-time system for secure soldier SOS and health telemetry over a simulated LoRaWAN network with a mobile UAV gateway, reproducing trends from **Alghamdi, Alotaibi, and Tahir (2025)** and extending the baseline with adaptive emergency intervals, acknowledged SOS retransmission, multi-gateway redundancy/deduplication, AES-256-GCM payload encryption, JWT RBAC, and an officer-gated sanitized family relay.

> **Base Paper:** Alghamdi, Alotaibi, Tahir (2025), *"Simultaneous mobility of gateways and nodes in LoRaWAN: a key advancement for reliable soldier health monitoring"*, *Frontiers in Communications and Networks* 6:1621431, doi:[10.3389/frcmn.2025.1621431](https://doi.org/10.3389/frcmn.2025.1621431).

---

## Architecture

```mermaid
flowchart LR
  subgraph SIM["Simulated Radio & Mobility Layer (sim/core.js)"]
    N["Soldier Nodes (RWP, AES-256-GCM)"]
    L["LoRa PHY (ToA, 3D Path Loss, ADR, Collisions)"]
    U["UAV Gateway (Static / RWP / Linear / GM)"]
    T["Fixed Tower Gateway (Redundant)"]
    N --> L
    L --> U
    L --> T
  end

  subgraph SRV["Real Network & Security Server (Express + SQLite + WS)"]
    I["Ingest & Dedup (server/ingest.js)"]
    D["SQLite DB (Ciphertext + Receptions + Audit)"]
    C["AES-256-GCM Crypto (server/crypto.js)"]
    R["Family Sanitizer & Officer Gate (server/relay.js)"]
    A["JWT Auth & RBAC (server/auth.js)"]
    W["Role-Filtered WebSocket Hub (server/ws.js)"]
    I --> D
    I --> R
    D --> C
    A --> C
    A --> R
    A --> W
  end

  subgraph UI["React Command-Center Dashboard (client/)"]
    CMD["Command View (SVG Map, Decrypt, Sweeps)"]
    OFF["Officer View (Approve SOS & Family Relay)"]
    FAM["Family Portal (Sanitized Approved Status Only)"]
  end

  U -- "POST /api/ingest" --> I
  T -- "POST /api/ingest" --> I
  C --> CMD
  C --> OFF
  R --> OFF
  R --> FAM
  W --> CMD
  W --> OFF
  W --> FAM
```

---

## What Is Simulated vs Real

| Component | Status | Implementation Details |
| :--- | :--- | :--- |
| **LoRaWAN RF & PHY** | **SIMULATED** | Semtech SX1276 Time-on-Air formula, 125 kHz SF7–SF12 sensitivities (`-123` to `-137` dBm), 3D log-distance path loss (`d0=40m`, `PL0=122dB`, `n=2.2`) + log-normal shadowing (`sigma=3.5dB`), same-channel/same-SF collision detection, ADR, downlink ACK link model, node energy (`E = Ptx*ttx + Prx*trx`). |
| **Node & UAV Mobility** | **SIMULATED** | Seeded Random Waypoint soldiers (`0.97–1.81 m/s`) and Static / Random Waypoint / Linear / Gauss-Markov (`alpha=0.75`) UAV over `200m × 1000m` at `60m` default altitude. |
| **Network Server & API** | **REAL** | Express REST server (`server/routes.js`) + authenticated WebSocket hub (`server/ws.js`). |
| **Database & Dedup** | **REAL** | SQLite (`better-sqlite3` with automatic `node:sqlite` fallback). Stores encrypted packets once per `(node_id, seq)` and records every hearing gateway in `gateway_receptions`. |
| **Encryption & RBAC** | **REAL** | AES-256-GCM payload encryption (`server/crypto.js`, key in `.env`), bcryptjs password hashes, JWT RBAC (`command`, `officer`, `family`), and persistent `audit_log`. |
| **SOS & Family Gate** | **REAL** | Server-side SOS queue, strict family sanitizer (strips GPS, unit, mission, vitals), and officer approval workflow before any family relay becomes visible. |
| **Dashboard & Charts** | **REAL** | Vite + React + Tailwind + Recharts UI with pure-SVG tactical sector map (no external map tiles). |

> **Honesty Rule:** This project uses a custom seeded discrete-event simulator (`sim/core.js`) rather than OMNeT++/FloRa or physical LoRa radios. We reproduce qualitative trends from Alghamdi et al. (2025) and never claim real-hardware measurements or paper-identical numbers.

---

## Paper vs Ours

| Aspect | Alghamdi et al. (2025) Baseline | The Sentinel Link (Ours) | Observed Result & Honest Notes |
| :--- | :--- | :--- | :--- |
| **Simulator Engine** | OMNeT++ / FloRa | Custom JS discrete-event core (`sim/core.js`) | Same core drives both `LIVE` (30 nodes, 60x) and `BATCH` (100–500 nodes, 10 reps, 1 day). |
| **Area & PHY** | 200m × 1000m, 868 MHz, BW 125 kHz, CR 4/8, 20B, SF7–12 ADR, 14 dBm | Same area & LoRa parameters (`sim/config.json`) | Semtech ToA verified (`78.08 ms` @ SF7, `1712.13 ms` @ SF12). |
| **Mobility Sweeps** | Static, RWP, Linear, Gauss-Markov across 100–500 nodes | Same 4 models, 10 seeded reps each | **Matches:** DER falls as nodes increase (`Linear: 93.8% → 90.6%`; `GM: 92.8% → 89.1%`). **Differs honestly:** Our `Static` central GW achieves `97.8% → 96.4%` vs `Linear` `93.8% → 90.6%` because our isotropic path-loss reaches the 513 m corners within SF12 (`-137 dBm`), whereas full-span linear patrol (`50m ↔ 950m`) briefly puts far-end nodes at ~900 m. |
| **Interval Sweep** | 300, 600, 900, 1800 s (600 s balanced) | Same sweep (`sweep_intervals.csv`) | **Matches:** Collisions fall `11,033 → 3,033 → 1,315 → 366` and energy falls `42.1 J → 21.5 J → 14.3 J → 7.3 J`. `600 s` balances DER (`87.5%`) and energy (`21.5 J`). |
| **Speed × Altitude** | UAV 5–30 m/s × 20, 40, 60, 80 m | Same sweep (`sweep_uav_speed_alt.csv`) | **Differs honestly:** Without an urban elevation-angle LoS blockage term, pure 3D distance gives slightly higher DER at `20 m` (`~92.5%`) than `80 m` (`~91.9%`). |
| **1. Adaptive Interval** | Fixed periodic interval | Normal `600 s`; switches to `10 s` on abnormal vitals/SOS until ACKed, then returns to `600 s` | Fixed `60 s` fast polling drops DER to **57.5%** and spikes energy to **203.5 J**; adaptive `600 s / 10 s` maintains **87.3% DER** and **22.3 J** while giving `10 s` emergency reporting. |
| **2. Acknowledged SOS** | Unacknowledged uplinks | Random-backoff SOS retransmit (max 5 tries) until downlink ACK | SOS delivery rate increases from **85.6%** (`600 s` unacked baseline) to **98.8%** (`98.4%` ACK rate). |
| **3. Redundant Gateways** | Single UAV gateway | UAV + Fixed Tower (`GW-TOWER-01`), server-side deduplication | DER improves **87.3% → 95.6%**, SOS delivery reaches **100.0%** (`0.81 s` latency), energy drops **22.2 J → 14.2 J**, UAV failover retains **85.0% DER / 99.6% SOS** (vs `0%` without redundancy), and tower failover retains **87.3% DER / 98.8% SOS**. |
| **4. Security & Privacy** | Plaintext simulation | AES-256-GCM ciphertext in DB, JWT RBAC (`command`, `officer`, `family`), officer-gated sanitized family relay, `audit_log` | Verified via unit tests (`tests/server.test.js`) and live role switching. |

---

## Setup & Running (Windows-Friendly)

### 1. Configure Environment & Install Dependencies
```powershell
Copy-Item .env.example .env
# Edit .env to set a 64-hex-char LORA_MASTER_KEY and JWT_SECRET (or leave SEED_* defaults in dev)
npm install
npm --prefix client install
```

### 2. Run Unit Tests (`node:test`)
```powershell
npm test
```

### 3. Generate Batch Experiment CSVs (`results/*.csv`)
```powershell
npm run experiments
```
Outputs:
- `results/sweep_mobility_nodes.csv`
- `results/sweep_intervals.csv`
- `results/sweep_uav_speed_alt.csv`
- `results/sweep_additions_comparison.csv`
- `results/summary.json`

### 4. Start Full Real-Time System (`SERVER` + `SIM` + `CLIENT`)
```powershell
npm run dev
```
- Frontend Dashboard: `http://localhost:5173`
- Backend API & WS: `http://localhost:3001`

### Seeded Local-Dev RBAC Credentials
| Role | Username | Default Dev Password | Capabilities |
| :--- | :--- | :--- | :--- |
| `command` | `command` | `sentinel-cmd-2025` | Full SVG tactical map, decrypted vitals/coords, simulator controls, experiment charts, audit log |
| `officer` | `officer` | `sentinel-off-2025` | Tactical view + approve/reject SOS escalations & release sanitized family messages |
| `family` | `family` | `sentinel-fam-2025` | Sanitized status portal only (released after officer approval; zero GPS, unit, mission, or vitals) |

*(In `NODE_ENV=production`, passwords are read from `SEED_COMMAND_PASSWORD`, `SEED_OFFICER_PASSWORD`, and `SEED_FAMILY_PASSWORD` and are never printed in terminal logs.)*

---

## Deployment (Render + Vercel)

The architecture splits cleanly into two hosts:
1. **Backend + Live Simulator (`server/index.js` + `sim/live.js`) on Render** (Node Web Service — supports persistent SQLite disk, stateful WebSockets, and the background `sim/live.js` loop).
2. **React Dashboard (`client/`) on Vercel** (Static Vite SPA).

> Make sure `results/*.csv` are committed to your Git repository so `/api/experiments` serves the Evaluation charts in production.

### Step 1: Deploy Backend + Simulator to Render
Create a **Web Service** on Render connected to your GitHub repository:
- **Runtime:** `Node` (Node 20+ / 22+ recommended)
- **Root Directory:** `.` (leave blank / repository root)
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- **Persistent Disk (optional but recommended):** Mount a disk at `/var/data` and set `DB_PATH=/var/data/sentinel.db`.

Set these **Environment Variables** in Render:

| Variable | Value / Example |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `CLIENT_ORIGIN` | `https://your-project.vercel.app` (comma-separated if multiple origins) |
| `LORA_MASTER_KEY` | 64-character hex key (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `JWT_SECRET` | Long random secret string |
| `SIM_INGEST_KEY` | Random shared secret string between `sim/live.js` and `server/routes.js` |
| `DB_PATH` | `/var/data/sentinel.db` (or `server/sentinel.db` if ephemeral) |
| `SEED_COMMAND_PASSWORD` | Strong password for `command` user |
| `SEED_OFFICER_PASSWORD` | Strong password for `officer` user |
| `SEED_FAMILY_PASSWORD` | Strong password for `family` user |
| `SERVER_URL` | *(Optional)* Leave unset on Render so `sim/live.js` defaults to `http://127.0.0.1:$PORT` |

### Step 2: Deploy Dashboard to Vercel
Import the same repository into **Vercel**:
- **Framework Preset:** `Vite`
- **Root Directory:** `client`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- *(Uses [client/vercel.json](file:///c:/Users/aisir/Downloads/The%20Sentinel%20Link/client/vercel.json) for SPA routing rewrites.)*

Set these **Environment Variables** in Vercel (using your Render service URL):

| Variable | Value / Example |
| :--- | :--- |
| `VITE_API_URL` | `https://your-sentinel-server.onrender.com` |
| `VITE_WS_URL` | `wss://your-sentinel-server.onrender.com` |

After Vercel finishes deploying, copy the live Vercel URL (`https://...vercel.app`) into Render's `CLIENT_ORIGIN` environment variable and redeploy/restart Render.

---

## API & WebSocket Reference

| Endpoint | Method | Role | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Public | Server health check |
| `/api/login` | `POST` | Public | Authenticate user (`command`/`officer`/`family`), issue JWT, log `AUTH_LOGIN` |
| `/api/auth/me` | `GET` | Any auth | Return current JWT user profile |
| `/api/uplink` | `POST` | Sim Key | Ingest encrypted gateway uplink (`uplinks`) & deduplicate across gateways (`gateway_receptions`) |
| `/api/sim/snapshot` | `POST` | Sim Key | Push live simulation snapshot & fetch queued UI commands |
| `/api/sim/state` | `GET` | `command`, `officer` | Latest live simulator snapshot |
| `/api/sim/command` | `POST` | `command`, `officer` | Trigger SOS, toggle UAV/Tower failure, switch mobility/speed/timeScale |
| `/api/sim/sos` | `POST` | `command`, `officer` | Trigger an SOS on a target or random soldier node |
| `/api/sim/gateway` | `POST` | `command`, `officer` | Toggle UAV/Tower failure or redundant tower mode |
| `/api/nodes` | `GET` | `command`, `officer` | Tracked soldier node registry (`nodes` table) |
| `/api/packets` / `/api/uplinks` | `GET` | `command`, `officer` | Return deduplicated `uplinks`, all `gateway_receptions`, and decrypted payloads |
| `/api/sos` | `GET` | `command`, `officer` | List SOS escalation events (`alerts` table) |
| `/api/sos/:id/decision` | `POST` | `officer` | Approve, reject, or resolve an SOS escalation (`audit_log`) |
| `/api/family/messages` | `GET` | Any auth | `family` gets approved sanitized rows only; `officer`/`command` see queue |
| `/api/family/messages/:id/decision` | `POST` | `officer` | Approve or reject sanitized family relay (`audit_log`) |
| `/api/audit` | `GET` | `command`, `officer` | Immutable security and operational audit log |
| `/api/experiments` | `GET` | `command`, `officer` | Parsed CSV sweep datasets from `results/` |
| `/ws?token=<JWT>` | `WS` | Any auth | `command`/`officer` receive `SIM_SNAPSHOT`, `UPLINK_RECEIVED`, `SOS_*`; `family` receives only `FAMILY_HEARTBEAT` & `FAMILY_MESSAGE_RELEASED` |

---

## Limitations
- **Simulated Radio Layer:** LoRaWAN PHY propagation, collisions, ADR, and node energy are computed mathematically in `sim/lora.js` and `sim/core.js` rather than measured on physical SX1276/SX1302 hardware or OMNeT++/FloRa.
- **Channel & Terrain Simplifications:** Uses an isotropic 3D log-distance path-loss + log-normal shadowing model without elevation-angle air-to-ground LoS/NLoS terrain blockage, multipath fading, or inter-SF imperfect orthogonality.
- **Key Management:** Uses a pre-shared symmetric AES-256-GCM master key in `.env` (`LORA_MASTER_KEY`) rather than LoRaWAN 1.1 OTAA Join-Server per-device session key derivation (`AppSKey`/`NwkSKey` rotation).
- **Demo Credentials & Local SQLite:** Default seeded accounts (`command`, `officer`, `family`) and single-node SQLite persistence are intended for demonstration and evaluation rather than multi-node high-availability deployment.

---

## Future Work (Out of Scope)
- Border surveillance computer-vision / AI target detection
- Physical LoRaWAN hardware transceivers (SX1276/SX1302) and real RF field trials
- Multi-UAV swarm coordination and dynamic inter-UAV backhaul routing
