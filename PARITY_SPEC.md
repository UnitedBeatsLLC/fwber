> ## ⚠️ SUPERSEDED — CORRECTION BANNER (Procedure #4, Dec 18, 2026)
>
> The parity / Standard–Advanced mode doctrine in this document is **no longer in force**. The full ruling sequence:
>
> 1. **Dec 18, 2026 (morning)** — Robert's always-show rule: functionality hidden behind mode switches, tiers, or "advanced" gates is removed; all features are shown.
> 2. **Dec 18, 2026, 22:21 EST** — Robert reversed that morning's removal fleet-wide and ordered the Simple/Advanced mode system restored everywhere.
> 3. **Dec 18, 2026, 22:41–22:42 EST** — Robert's **standing rule, which supersedes both earlier positions**: *"most of the time don't need to hide anything under advanced, just have one ui"* — the default across all UI is **ONE surface, nothing hidden under Advanced**; a Simple/Advanced split happens **only case-by-case, ruled per surface by Robert**.
>
> Under the standing rule, FWBer's parity mode system (`lib/parity.ts`, `ParityProvider`, the header `ParityToggle`, and the superior-feature gating of the Spaces/Economy/Studio launcher hubs) was **removed** in the one-UI build (staged as v2.3.150): every launcher card is simply shown on the one UI. This document is retained below, unedited, as history only — do not implement from it. Any future mode split on a specific surface requires Robert's case-by-case ruling first.

# PARITY_SPEC.md — Customer-Facing UI Parity & Superior-Mode Framework

> **Product:** FWBer (privacy-first social & dating platform) — web client (`fwber-frontend`), mobile (`mobile/`), whitelabel-branded pages.
> **Purpose:** Make FWBer's default customer-facing UI **visually + functionally identical to the standard competing dating products**, while preserving — and hiding behind a switch — every feature that is superior to or unique versus those competitors. Parity is the default; superiority is one flip away.
> **Status:** Framework + spec (Phase 0). Implementation phased below.

---

## 1. Why parity-by-default, superiority-on-demand

Competing products (Tinder, Bumble, Hinge, …) have trained users on a shared visual + interaction vocabulary. When FWBer's default surface speaks that vocabulary exactly, three things happen:

1. **Approachability** — a new user instantly knows how to use it; zero learning curve, no "what is this weird app" friction.
2. **Legible superiority** — parity proves "we do everything they do." Flipping the switch reveals "…and we also do *this*." The contrast makes the advantage obvious instead of merely asserted.
3. **A lab for interface evolution** — building the *same* elements multiple ways (competitor-style vs. FWBer-style) forces us to understand each element's real purpose and lets us A/B and learn, then order the layout for maximum efficiency and intuition.

**Non-negotiable:** every existing FWBer capability is *preserved*. Nothing is deleted. Superior/unique features are hidden behind flags by default and remain fully developed.

---

## 2. Competitor set (parity targets)

FWBer is a proximity + values + privacy dating platform, so its competitive set spans the mainstream swipe apps (the shared visual language) and the niche/compatibility apps (its truer rivals):

| Competitor | Category | What FWBer matches from it |
|---|---|---|
| **Tinder** | Mainstream swipe dating | The canonical card-stack / swipe discovery, tab shell, profile, match modal, Gold-style paywall |
| **Bumble** | Mainstream, women-first | Card stack + "opening move" messaging gate, mode switcher (Date/BFF/Bizz) |
| **Hinge** | Relationship, prompt-based | Prompt/like-with-comment discovery, "Most Compatible", voice notes |
| **OkCupid** | Compatibility/question matching | Match-% cards, question compatibility, browsing + DoubleTake |
| **Grindr** | Proximity grid (LGBTQ+) | Nearby grid by distance, "taps," explore/tribes, online-now |
| **Feeld** | Discretion / ENM / couples | Desires tags, paired/couple accounts, incognito/discretion affordances |

Parity target = **the shared element vocabulary** below. Where competitors diverge on one element (e.g. swipe vs. prompt-like), FWBer's parity default uses the **most mainstream** convention (Tinder-style card stack), and the alternates become variants we can implement to learn.

---

## 3. Element-by-element parity targets

> **Deep inventory now lives in `COMPETITIVE_ELEMENT_AUDIT.md`** (Phase 1, v2.3.133): per-competitor (Tinder, Bumble, Hinge, OkCupid, Grindr, Feeld) element inventories with intent → placement → copy → function → FWBer parity/advanced mapping, plus the shared-vocabulary build specs. Consult that file before building or refactoring any screen; the summaries below remain the quick index.

For each element: **meaning/purpose → standard appearance → standard function → FWBer parity requirement.**

### 3.1 Navigation shell
- **Purpose:** orient + jump between core tasks. **Appearance:** persistent bottom tab bar (mobile) / left rail or top nav (web): Home/Discover, Likes/Matches, Messages, Profile, (Search/Explore), Settings. **Function:** one-tap task switching; active-tab highlight.
- **Parity:** identical tab set, icons, labels, and active-state styling to the mainstream convention.

### 3.2 Onboarding / signup
- **Purpose:** create account + set preferences fast. **Appearance:** step wizard — email/phone/SSO → DOB/age → gender → location permission → photos → bio/prompts → preference setup (age range, distance, gender sought). **Function:** validation, progress bar, skip-where-allowed.
- **Parity:** same step order + fields; "Continue with Google/Apple" buttons.

### 3.3 Profile (view + edit)
- **Purpose:** represent the person. **Appearance:** photo carousel (1st photo dominant), name/age headline, distance-away, badges (verified), bio, prompt answers, interest tags, work/education, height. **Function:** tap-through photos, "like"/message CTA, edit mode with add/remove photos + fields.
- **Parity:** identical field set + layout; verified checkmark; "Edit profile" flow.

### 3.4 Discovery (the core surface)
- **Purpose:** browse/decide on people nearby. **Mainstream appearance:** a **card stack** — photo-first, name/age overlaid, distance, tap for full profile; **swipe right = like, left = pass, up = super-like**; action buttons (rewind, pass, like, super-like, boost); filter button. **Function:** gesture + button decisions, deck refill, "no more people" state.
- **Parity default:** Tinder-style swipe card stack. **Alternates (variants):** Hinge scroll+prompt-like, OkCupid match-% cards, Grindr proximity grid — implemented as switchable variants to learn from.

### 3.5 Matching
- **Purpose:** confirm mutual interest. **Appearance:** "It's a Match!" modal with both photos + CTA (send message / keep swiping); matches list. **Function:** create match on mutual like, unmatch, (premium) see-who-likes-you.
- **Parity:** identical match modal + matches list + unmatch.

### 3.6 Messaging
- **Purpose:** converse after match. **Appearance:** inbox list (match avatars, last-message preview, unread dot) → chat thread (bubbles, timestamps, composer: text / GIF / photo / voice note / video call), read receipts. **Function:** send/receive, media, typing indicator, opening-move prompt (Bumble), unmatch/report.
- **Parity:** standard inbox + bubble thread + media composer + read receipts.

### 3.7 Filters & search
- **Purpose:** narrow the pool. **Appearance:** filter sheet (age range slider, distance slider, gender, height, "verified only", "online now"); advanced filters behind premium. **Function:** apply/reset, live count.
- **Parity:** identical filter set + slider UX.

### 3.8 Premium / monetization
- **Purpose:** convert. **Appearance:** paywall/upgrade screen with tier cards (e.g. Plus/Platinum), feature comparison, Boost / Super-Like / See-likes-you upsells, "Manage subscription." **Function:** Stripe/Apple/Google purchase, restore, entitlement gating.
- **Parity:** same tier layout + upsell surfaces (wired to FWBer's token/Stripe economy).

### 3.9 Settings & safety
- **Purpose:** control account + feel safe. **Appearance:** settings list (Account, Privacy — show distance, incognito, read receipts; Notifications; Help; Logout; Delete account) + Safety center (block/report, photo verification, emergency). **Function:** toggles, block/report flow, data export/delete.
- **Parity:** identical settings taxonomy + block/report + photo-verification affordance.

---

## 4. FWBer feature mapping — parity vs. superior (hidden by default)

> Every row is **preserved**. "Superior/unique" rows are **hidden behind a flag by default** and revealed by the master switch.

### 4.1 Parity (shown by default, matches competitor look/function)
| FWBer surface | Parity treatment |
|---|---|
| Nav shell, onboarding, profile, filters, settings, safety | Match mainstream taxonomy/layout exactly |
| Discovery | Tinder-style swipe card stack (photos shown, "distance away") |
| Matching + messaging | Standard match modal, inbox, bubble chat, media, read receipts |
| Monetization | Standard tier/boost/see-likes paywall over FWBer's token + Stripe economy |

### 4.2 Superior / unique (hidden behind switch by default)
| Feature | Why it's superior/unique | Parity-mode behavior |
|---|---|---|
| **AI Avatars (anti-catfish)** | Eliminates photo fraud + superficial judgment | Show real photos like competitors; AI avatars only in superior mode |
| **Value/personality compatibility matching** | OkCupid-style geometric-mean compatibility, not bare swipe | Swipe deck by default; compatibility score + match-% only in superior mode |
| **Fuzzy location + ZK proximity proofs** | Privacy mathematically proven; no exact GPS | Show "2 mi away" like competitors; fuzzy/ZK distance only in superior mode |
| **No-rejection-state model** | Follow/Interested unilateral + private; no pending/reject signal | Standard like/match affordances; the no-rejection model in superior mode |
| **Local Pulse** | Ephemeral hyper-local vibe feed (unique) | Hidden |
| **Wingman AI (Cosmic/Vibe/Nemesis)** | Proactive real-world nudges + conversation assists | Hidden |
| **ZK-Identity Verification** | Stronger than competitors' photo verify | Hidden (competitor-style photo verify shown for parity) |
| **Ghost Mode / AR Ghost nav / Safe Walk / Panic** | Superior safety + discretion | Basic block/report shown for parity; advanced safety in superior mode |
| **Token economy, Solana wallet, bounties, boosts/gifts** | Richer than competitors' simple boosts | Standard boost/see-likes for parity; full economy in superior mode |
| **Relationship tiers, photo/face reveal gates, confessional voice mode** | Nuanced intimacy control | Hidden |

---

## 5. Parity-mode flag architecture

Build **on top of** the existing system (`lib/featureFlags.ts` + `lib/hooks/use-feature-flags.ts`), which already supports env-var defaults, optional backend runtime sync, and a Cypress window override. Add a **parity/superior layer**:

- **`uiParityMode`** (default **ON**): when ON, render only the parity-matched elements (competitor look/function); gate all superior/unique surfaces behind `isSuperior('feature')`.
- **Superior feature flags** (each default **hidden**, individually toggleable): `aiAvatars`, `compatibilityMatching`, `fuzzyZkLocation`, `noRejectionModel`, `localPulse`, `wingmanAi`, `zkIdentity`, `ghostSafety`, `tokenEconomy`, `intimacyTiers`.
- **`superiorMode`** (master switch, default OFF): a single flip that turns ON all superior flags — the "we can also do much better" switch.
- **Override order** (most → least specific): runtime user/admin toggle → per-feature superior flag → `superiorMode` → `uiParityMode` default → env var.
- **Surfaces:** one shared hook (`useParity()`) consumed by web + mobile + whitelabel pages so parity is consistent everywhere; whitelabel brands can pin `uiParityMode=ON` (pure parity) or enable superior features per tier.

Pseudocode contract:
```ts
const { parity, superior, show } = useParity(); // show('aiAvatars') => false in parity mode
// parity mode ON  => discovery = swipe deck, photos, standard chat; show('aiAvatars') === false
// superiorMode ON => show('aiAvatars') === true, Local Pulse + Wingman visible, compat score shown
```

---

## 6. Surface coverage & phasing

- **Phase 0 (this spec):** framework, competitor analysis, flag architecture. ✅
- **Phase 1 — Web client parity skin:** nav shell, discovery (swipe deck), profile, matching, messaging, filters, paywall — competitor-styled, superior hidden. Then wire superior features behind flags.
- **Phase 2 — Mobile parity:** same treatment in the React Native/Expo app.
- **Phase 3 — Whitelabel branded pages:** parity-consistent branded variants; per-brand flag pinning.
- **Phase 4 — Interface variant exploration:** implement the *same* elements multiple ways (competitor-style vs FWBer-style; e.g. swipe deck vs prompt-like vs proximity grid), A/B them, measure ease/intuition/effectiveness, and order layout by importance/usage frequency. Goal: absolute ease + intuitive ordering, learning from each variant.

---

## 7. Open decisions (flag for Robert)
1. **Discovery parity default:** confirm Tinder-style swipe deck as the default parity skin (vs. Hinge prompt-style). Recommendation: swipe deck = the shared mainstream vocabulary.
2. **AI-avatar handling in parity mode:** show real photos (competitor-like) or keep AI avatars as the default *photo* while matching competitor layout? Recommendation: real photos for true parity; AI avatars opt-in via superior mode.
3. **Whitelabel scope:** which brands/tenants first, and do any need pure-parity (all superior hidden) vs. tiered?
4. **Mobile parity timing:** parallel with web, or after web proves the pattern?
