# VISION.md — The Ultimate fwber Architecture & Philosophy

> **Last Updated:** 2026-12-29
> **Version:** production 2.3.166
> **Goal:** To serve as the definitive North Star for all human and AI agents working on the fwber project.
>
> **Editorial note (Dec 29, 2026 docs rewrite):** the philosophy and the
> Five Pillars below are Robert's text and stand as written — Pillar 5 in
> particular is a ruling, not a draft. Factual claims elsewhere in this
> file (stack, feature maturity) were corrected to the Dec 2026 verified
> record; where this vision describes the horizon rather than the present,
> `PROJECT_STATUS.md` is the document of record for what is actually live.

---

## 🚀 1. The Core Philosophy

**fwber** is a privacy-first, proximity-based social operating system designed for the physical world. It actively rejects the gamified, swipe-based, infinite-scroll, superficial dopamine loops of traditional dating apps.

fwber facilitates **intentional, real-world connections** through technology that gets out of the way. We believe technology should orchestrate real-life serendipity, not keep users glued to screens.

### 🌟 The Four Pillars
1. **Privacy is a Human Right**: In an age of surveillance capitalism, fwber is a sanctuary. We do not sell user data. We do not track exact GPS coordinates continuously (fuzzy location only). We allow "Ghost Mode" and incognito browsing, and rely on mathematically proven privacy via **Zero-Knowledge (ZK) Proximity Proofs** and **ZK-Identity Verification**.
2. **The "Anti-Catfish" Guarantee**: By defaulting to **AI-generated Avatars** until a mutual match occurs, we eliminate superficial judgment and profile picture fraud. Physical attraction is revealed *after* a connection is established, or via secure, consensual "Face Reveals."
3. **Proximity is Power**: The most meaningful connections happen with the people around you right now. The **Local Pulse** is a real-time, ephemeral feed of the vibe of your immediate vicinity—not a global feed of influencers. It is the digital aura of a neighborhood.
4. **Safety by Design**: From **Geo-Spoof Detection**, **Hardware Token API**, to **End-to-End Encrypted Messaging**, safety is baked into the architecture at the deepest levels, not added as a feature toggle.
5. **No Rejection State** (Robert, 2026-11-16): fwber has NO friend requests. The bilateral friend mechanism on platforms like Facebook manufactures visible rejection — a request sent is a verdict pending, an unanswered request is a legible "no," and clique behavior follows from that signal. fwber achieves the same functionality without it: **Follow / Interested** is unilateral and private, and privacy/visibility is governed by **mutual interest only**. When interest is mutual, the connection unlocks (messaging, face reveals, shared audience). When it isn't, nothing is shown to either side — no pending state, no ignored request, no rejection signal, ever. Do NOT implement friend-request, pending-request, or accept/decline flows anywhere in the product.

---

## 🏗️ 2. Architectural Vision & Technology Stack

fwber is a bleeding-edge, high-performance platform capable of handling extreme concurrency in dense urban environments (festivals, conferences, downtowns).

### The Modern Stack (current, Dec 2026)
*   **Backend**: Node.js (ESM) / Express.js 5 / TypeScript (`fwber-backend-ts`, port `4003`). High-concurrency API layer with strict Zod validation, Prisma ORM, and shared on-box local LLM inference (`gemma-4-heretic` via Ollama, `AI_PREFER_LOCAL=true`) with multi-provider cloud fallback. FWBer is all-TypeScript; the Laravel/PHP backend was deleted in April 2026.
*   **Real-time**: Socket.io via the apex (`wss://fwber.online/socket.io/`) for bidirectional communication (Chat, Typing, Nudges, Local Pulse, Emotional Auras). The `ws.fwber.online` subdomain is idle.
*   **Database**: MySQL + Redis on Hetzner (`5.161.250.43`) with Prisma-driven schema management and automated nightly backups (`/var/backups/fwber/`).
*   **Frontend**: Next.js 16.4.3 (React 19.3.1, standalone output on port `3000` at `fwber.online`) utilizing App Router Server Components, PWA capabilities, glassmorphism/particle UI, and TailwindCSS.
*   **Mobile**: React Native 0.83 / Expo 55 (`mobile/`) with Expo Router and NFC hardware tap integration.

### The Distributed Next-Gen Phase
*   **Rust Geo-Screener Microservice**: A high-density Rust microservice utilizing H3 or S2 spatial indexing (`fwber-geo`). Calculates the Local Pulse in sub-millisecond time.
*   **ActivityPub Federation**: fwber nodes can federate, allowing cross-server discovery and interaction via standard WebFinger and ActivityPub inbox/outbox protocols.
*   **CRDT Offline Sync**: Conflict-free Replicated Data Types allowing seamless offline chatting, syncing smoothly via IndexedDB when devices regain connection.

---

## 🔮 3. The Feature Horizon

> State check (Dec 29, 2026): the lists below mix shipped features with
> horizon items. Verified live today: AI avatars (consent-gated job
> pipeline, Phase 0; Phase 1 built, undeployed), relationship tiers and
> photo reveals (message-count-based), the FWB token economy, E2E-encrypted
> chat, Local Pulse, and multi-party relationship units (Stage 1). Not
> verified as live product features: ZK-identity verification (the
> moderation driver still reports `mock` and photo verification
> auto-approves), Safe Walk tracking, panic buttons, BLE hardware tokens,
> and AR navigation. `PROJECT_STATUS.md` governs.

### Currently Realized (Phase 1-4)
- **Identity & Discovery**: AI Avatars, ZK-Identity Verification (Anti-Catfish), Local Pulse feed.
- **Engagement**: Relationship Tiers, Photo Reveals, Token Economy (FWB), Leaderboards, Achievements.
- **Communication**: E2E Encrypted Chat, Voice-Only Confessional Mode, Proximity Chatrooms, Event Discussion Boards.
- **Viral Mechanics**: "Rate My Cat", Wingman AI (Cosmic, Vibe, Nemesis).
- **Merchant Integration**: Sponsored local deals seamlessly integrated into the Pulse.
- **Safety**: Safe Walk Tracking, Panic Buttons, Hardware Tokens (BLE), AR "Ghost" Navigation.

### The Next Frontier (Phase 5+)
- **Value-Aligned Matching (CORE COMPLETE - v2.1.5)**: AI-powered "OkCupid-style" matching engine assessing shared life goals and ethical frameworks via a geometric-mean compatibility heuristic and weighted importance.
- **The AI Wingman Evolution**: A proactive agent that watches conversation flow and suggests real-time nudges ("You've been chatting for 3 days — suggest this nearby jazz event!").
- **Dynamic Emotional Avatars**: Avatars that shift their visual "aura" based on the user's recent sentiment and activity.
- **Neighborhood Social Layer**: Expanding the Local Pulse to serve as a hyper-local neighborhood forum ("Nextdoor meets modern dating").

---

## 🎨 4. Design Language & UX

*   **Aesthetic**: "Neon-Professional" / "Cyber-Noir". Deep dark modes, subtle glowing accents, glassmorphism for overlays, maintaining high-contrast typography and absolute usability.
*   **Experience**: Fluid, app-like interactions. Zero page reloads for core flows. Instant optimistic UI updates backed by robust error recovery. The app should feel *alive* but never overwhelming.
*   **Tone**: Confident, slightly edgy, yet universally respectful and safe.

---

## 🛡️ 5. AI Governance & Protocol

All AI agents (Claude, Gemini, GPT) working on this repository must adhere to the following universal directives:
1.  **Read the Documentation First**: Always sync with `AGENTS.md`, `docs/UNIVERSAL_LLM_INSTRUCTIONS.md`, and `TODO.md` before writing code.
2.  **Avoid Destructive Laziness**: Do not leave `// TODO: Implement this` when asked to write a feature. Implement it fully with proper error handling and UI polishing.
3.  **No `console.log` in Production**: Use structured logging.
4.  **UX Anti-Patterns**: Never use native `alert()` or `confirm()`. Use the established Toast system or custom Modals.
5.  **Autonomous Progression**: When executing a protocol, push through to completion. Anticipate edge cases. Update the `VERSION` and `CHANGELOG.md` autonomously.

## The Autonomous Execution Protocol (v2.0.21)
The fwber platform operates on a "Self-Correcting Autonomous Protocol". This system uses AI agents to monitor repository health, execute maintenance tasks, and adjust behavioral settings (Strict Mode, Subagent Delegation) in real-time. The goal is a zero-maintenance, self-evolving social graph that scales without human intervention.
