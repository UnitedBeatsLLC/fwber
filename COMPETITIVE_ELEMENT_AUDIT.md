> ## ⚠️ SUPERSEDED — CORRECTION BANNER (Procedure #4, Dec 18, 2026)
>
> The parity / Standard–Advanced mapping doctrine in this document (including the "Rule of the program" below and the parity-vs-advanced element mappings) is **no longer in force**. The full ruling sequence:
>
> 1. **Dec 18, 2026 (morning)** — Robert's always-show rule: functionality hidden behind mode switches, tiers, or "advanced" gates is removed; all features are shown.
> 2. **Dec 18, 2026, 22:21 EST** — Robert reversed that morning's removal fleet-wide and ordered the Simple/Advanced mode system restored everywhere.
> 3. **Dec 18, 2026, 22:41–22:42 EST** — Robert's **standing rule, which supersedes both earlier positions**: *"most of the time don't need to hide anything under advanced, just have one ui"* — the default across all UI is **ONE surface, nothing hidden under Advanced**; a Simple/Advanced split happens **only case-by-case, ruled per surface by Robert**.
>
> Under the standing rule, FWBer's parity mode system was **removed** in the one-UI build (staged as v2.3.150): the launcher hubs show every card unconditionally. This document is retained below, unedited, as history and as a competitor-element inventory only — its parity-vs-advanced mappings must not be implemented. Any future mode split on a specific surface requires Robert's case-by-case ruling first.

# COMPETITIVE_ELEMENT_AUDIT.md — Per-Competitor Element Inventory

> **Product:** FWBer (privacy-first social & dating platform) — web (`fwber-frontend`), mobile (`mobile/`), whitelabel-branded pages.
> **Purpose:** The deep element inventory behind `PARITY_SPEC.md` §3. For every element of every competing product: **user intent → visual placement → descriptive copy → functional behavior → FWBer parity-vs-advanced mapping**. This is the reference used *before building or refactoring any screen*: if an element is not in this audit, it is not yet specified.
> **Status:** Phase 1 deliverable (competitive analysis). Sources: stable, widely-documented product UIs as of 2026-12; competitor UIs evolve — treat volatile details (exact copy, icon glyphs, paywall prices) as approximate and re-verify against the live apps before pixel-level work.
> **Rule of the program:** every FWBer capability is preserved. Standard view (`uiParityMode=ON`) shows only competitor-matched elements in competitor look/function; Advanced view reveals superior/unique features (`useParity()`, `components/ParityToggle.tsx`).

---

## 0. How to read this audit

Each competitor gets a posture summary and an element inventory. Columns:

| Column | Meaning |
|---|---|
| **Intent** | What the user is trying to accomplish with the element |
| **Placement** | Where it lives visually (shell position, z-order, gestures) |
| **Copy** | Typical descriptive text/labels users read (approximate; re-verify before pixel work) |
| **Function** | What it actually does, including states and edge behavior |
| **FWBer mapping** | Our parity requirement: which FWBer surface matches it, and whether any part is advanced-only |

Elements common to all competitors (nav shell, profile, filters, settings/safety, paywall) are specified once in §7 with per-competitor deltas — that shared vocabulary *is* the parity baseline.

---

## 1. Tinder (mainstream swipe dating — the canonical vocabulary)

**Posture:** photo-first, high-volume, low-friction browsing; gamified but simple; the UI most users have trained on. Parity default for discovery = Tinder's card stack.

| Element | Intent | Placement | Copy (approx.) | Function | FWBer mapping |
|---|---|---|---|---|---|
| **Card stack (deck)** | Browse candidates one at a time | Center stage, top photo dominant, next-card edge peeking behind | Name, age overlaid bottom-left; green dot = online now; distance badge | Swipe right = like, left = pass, up = super like; tap = full profile; deck refills; "no more people" end-card with filter upsell | **Parity default:** `components/` deck renders real photos (not AI avatars) in parity mode; `aiAvatars` advanced-only |
| **Action buttons** | Decide without gestures | Row under deck: rewind, ✕, ★, ♥, boost (icons vary) | Tooltips/aria: "Rewind/Pass/Super Like/Like/Boost" | Same actions as gestures; rewind (paid) restores last card | **Parity:** identical row + order; rewind/boost wired to FWBer token economy in advanced mode |
| **Super Like** | Signal strong interest | ★ button; blue star on the card when received | "You super liked X" / "X super liked you — swipe to see" | Limited free/day, unlimited paid; recipient sees a dedicated like queue | **Parity:** standard limited super-like; unlimited = premium entitlement |
| **Likes You grid** | See who already liked you | Gold/blurred grid behind paywall | "N people like you" + blurred tiles | Unblurred with Gold; click = jump to profile | **Parity:** same blurred-grid paywall; implementation reads FWBer likes API |
| **Match modal ("It's a Match!")** | Confirm mutual interest | Full-screen takeover on mutual like | "It's a Match!" + both photos + "Send message" / "Keep swiping" | Creates match; CTA opens composer or dismisses | **Parity:** identical modal layout/CTAs (see §7) |
| **Gold/Platinum paywall** | Convert | Tier cards, feature matrix | "Get Tinder Gold" / "See who likes you", boost bundles | Stripe/StoreKit purchase, restore, entitlement gating | **Parity:** tier-card layout over FWBer's Stripe + token economy; token/Solana details advanced-only |
| **Boost** | Increase visibility temporarily | Paywall/rocket icon | "Be a top profile in your area for 30 minutes" | Timed visibility multiplier; purchase or entitlement | **Parity:** standard boost semantics + countdown |
| **Passport (location change)** | Browse elsewhere | Paid feature in settings/boost | "Swipe around the world" | Changes discovery location | **Parity affordance exists;** FWBer's fuzzy/ZK location stays advanced (`fuzzyZkLocation`) |
| **Read receipts / typing** | Conversational awareness | In-thread, small indicators | "Seen" / typing dots | Toggleable (paid in some tiers) | **Parity:** same indicators (see §7 messaging) |

---

## 2. Bumble (women-first, mode-switched)

**Posture:** same card vocabulary as Tinder but with a **mode switcher** and a **messaging gate** ("opening move"). Discrete Date / BFF / Bizz modes.

| Element | Intent | Placement | Copy (approx.) | Function | FWBer mapping |
|---|---|---|---|---|---|
| **Mode switcher** | Separate contexts of use | Top segmented control / swipe between modes | "Date / BFF / Bizz" (or "Date / BFF" now) | Switches deck, matching rules, and profile fields per mode | **Parity structure:** segmented switch exists; FWBer modes map to discovery intents (Date / Friends / Networking) as a layout variant — Phase 4 variant candidate |
| **Card stack + actions** | Browse | Same as Tinder with distinct ✕/♥ circle buttons | Name, age, distance, "Recently active" | Swipe + tap semantics identical to Tinder vocabulary | **Parity:** shared deck spec (§1) |
| **Opening move / women-first messaging gate** | Reduce low-effort openers | In new-match thread | "Make the first move" / prompt the opener | In women-match-women, either opens; in heterosexual matches, women message first (24h window) | **Parity affordance:** standard gated-composer state; FWBer's `noRejectionModel` interest-unlock narrative stays advanced |
| **24-hour expiry + Extend** | Create urgency, monetize | In match list and thread | "Expires in 23:59" / "Extend match" | Match lapses without first message; one free extend/day, more paid | **Parity:** identical expiry + extend affordance (timer state on match cards) |
| **Compliments** | Like with text pre-match | On profile, comment field | "Send a compliment" | Paid limited; recipient sees it in likes queue | **Parity:** maps to Hinge-style like-with-comment (§3) as one shared "commented like" element |
| **Snooze / Incognito** | Discretion | Settings/visibility | "Snooze my profile" | Hides profile without deleting | **Parity:** standard snooze toggle; FWBer `ghostSafety` (AR ghost, safe walk, panic) advanced-only |
| **Premium tiers** | Convert | "Premium+" cards | "Unlimited likes, see who liked you, travel" | Purchases + entitlements | **Parity:** tier-card layout (see §7) |

---

## 3. Hinge (prompt-based, relationship-oriented)

**Posture:** profile-as-conversation; **prompt answers** are the primary content; **like-with-comment** instead of blind swipes; "Most Compatible" daily pick.

| Element | Intent | Placement | Copy (approx.) | Function | FWBer mapping |
|---|---|---|---|---|---|
| **Prompt cards (profile sections)** | Show personality | Scrollable profile; photo/prompt alternation | "Two truths and a lie", "I geek out on…", "A life goal of mine" | User-authored answers; tap ❤ on a specific section to like it | **Parity:** profile supports prompt/answer blocks in the standard field set; FWBer's compatibility narrative advanced |
| **Like with comment** | Start meaningful conversation | Tap a section → comment box | "Send a like on this photo/prompt" | Like is attached to a section + optional comment; receiver sees it in likes queue | **Parity:** shared "commented like" element (with Bumble Compliments) |
| **Most Compatible** | Daily best match | First card of the day, badge | "Most Compatible" badge | Algorithm picks one/day; highlighted card | **Parity badge on standard deck;** FWBer's geometric-mean compatibility scoring stays advanced (`compatibilityMatching`) |
| **Discover / Standouts** | Browse beyond the deck | Secondary tab; grid of prompt cards | "Standouts" | Weekly refreshed grid; roses to stand out | **Parity:** secondary browse tab + "rose"-style standout token (maps to FWBer super-like variant) |
| **Roses** | Stronger signal than like | Standouts + like button | "Send a Rose" | Limited/paid; rose recipients prioritized | **Parity:** same semantics as Super Like (one shared element, distinct glyph) |
| **We Met** | Feedback loop | After date | "Did you meet up?" | Private feedback tunes the algorithm | **Parity affordance** (feedback prompt); wire to FWBer matching telemetry |
| **Voice prompts / video prompts** | Richer self-expression | In profile | 30s voice clip | Record/play inline | **Parity:** media-on-profile slots accept voice/video |
| **Messaging after match** | Converse | Standard thread | Bubbles + composer | Notes matches open on the liked section | **Parity:** shared thread (§7) with "opened on" context chip |

---

## 4. OkCupid (compatibility & questions)

**Posture:** explicit **match percentage**; long-form profiles; question-answer compatibility; DoubleTake quick-browse.

| Element | Intent | Placement | Copy (approx.) | Function | FWBer mapping |
|---|---|---|---|---|---|
| **Match % badge** | Triage candidates | On cards and profile headers | "92% Match" | Computed from question answers + weights | **Parity:** percentage badge rendered from neutral scoring in standard mode; FWBer's geometric-mean engine details advanced (`compatibilityMatching`) |
| **Question engine** | Compute compatibility | "Questions" tab; match/note-answer flows | "How do you feel about…?" answer scales + importance | Answer questions; importance weighting; public/private answers | **Parity:** full question flow (this is mainstream vocabulary for compatibility apps); FWBer's ZK-backed variants advanced |
| **DoubleTake** | Rapid browse | Stacked cards, Like/Nope/Pass | Photo + % + basics | Faster variant of the swipe deck with % shown | **Parity:** deck variant showing % badge (Phase 4 A/B variant vs. plain swipe) |
| **Match search filters** | Narrow pool | Sidebar/search tab | "Near you / Online now / Who you like" | Filter by answerable criteria, see filtered counts | **Parity:** shared filter sheet (§7) with the extended criteria set |
| **Intro messages** | First contact pre-match | On like | "Say hi" | Free intros on likes; reply opens chat | **Parity:** same "commented like" element as §3 |
| **Incognito / A-List** | Privacy + monetization | Premium settings | "Browse invisibly", "See who likes you" | Hide presence; unlock intros/likes visibility | **Parity:** standard incognito toggle; FWBer `ghostSafety` extras advanced |

---

## 5. Grindr (proximity grid)

**Posture:** **distance-first**; grid of nearby people (not a deck); fast, utilitarian, high-density; taps instead of swipes.

| Element | Intent | Placement | Copy (approx.) | Function | FWBer mapping |
|---|---|---|---|---|---|
| **Nearby grid** | See who's physically close | Main tab: photo tiles sorted by distance | Name, age, distance ("200 ft"), online recency | Tap tile → profile; grid refreshes on location | **Parity:** grid is a first-class discovery variant (Phase 4); distance strings match competitor format ("2 mi away") in standard mode — FWBer fuzzy/ZK distance advanced (`fuzzyZkLocation`) |
| **Taps** | Low-effort signal | Tap icon on profile / from grid | "Tapped you" | Equivalent of a like without message | **Parity:** shared lightweight-signal element |
| **Explore / Fresh faces** | Find beyond radius | Secondary tab | "Explore", "Fresh" | Browse other cities/new users | **Parity:** explore tab; FWBer's Passport analog uses `fuzzyZkLocation` in advanced |
| **Chat with photos/expiring** | Fast exchange | Thread | Photo share, "Saved albums" | Media messages; expiring album access (paid) | **Parity:** shared thread + media composer (§7) |
| **Unsend** | Retract message | Long-press message | "Unsend" | Removes for both (time-limited free) | **Parity:** standard unsend affordance |
| **Tribes / tags** | Identity facets | Filter + profile badges | Community tags | Filter discovery by tags | **Parity:** interest/tag chips in filters and profile (shared with Feeld desires) |
| **Incognito / Unlimited** | Privacy + monetization | Premium | "Incognito: visible only to those you chat with" | Hide from grid | **Parity:** standard incognito; FWBer ghost extras advanced |

---

## 6. Feeld (discretion, ENM, couples)

**Posture:** desires-first; **paired/couple accounts**; strong discretion tooling; open-minded positioning.

| Element | Intent | Placement | Copy (approx.) | Function | FWBer mapping |
|---|---|---|---|---|---|
| **Desires tags** | Express intent precisely | Profile + filter | "Desires: …" chips | Tag-based discovery + matching context | **Parity:** shared tag-chip element (with Grindr tribes) |
| **Paired / couple profiles** | Represent dyads | Profile header shows both members | "Connected as a couple" | Linked accounts, shared discovery, joint chat | **Parity:** linked-profile affordance (Phase 2-3 parity surface); FWBer relationship tiers/intimacy gates advanced (`intimacyTiers`) |
| **Incognito / Hide from friends** | Discretion | Visibility settings | "Incognito", "Hide from people you know" | Fine-grained visibility | **Parity:** standard incognito + hide-from-contacts toggle; ghost extras advanced |
| **Blur / private photos** | Consent-gated visuals | Profile photo states | "Unlock my photos" | Photos blurred until accepted | **Parity:** photo-consent states in the standard profile spec (see §7) — a mainstream element FWBer must show even though AI avatars are advanced |
| **Ping (priority like)** | Get seen | On profile | "Send a Ping" | Limited/paid priority signal | **Parity:** shared super-signal element (super like / rose / ping = one family) |
| **Voice notes** | Richer chat | Composer | Mic icon | Record/send voice | **Parity:** composer media set (§7) |

---

## 7. Shared vocabulary — the parity baseline (element specs with deltas)

These elements exist across competitors with only styling deltas. **This section is the build spec** for the standard view.

### 7.1 Navigation shell
- **Intent:** orient + jump between core tasks. **Placement:** mobile = persistent bottom tab bar (4–5 tabs); web = left rail or top nav. **Copy:** "Home/Discover", "Likes", "Messages", "Profile", (+ "Search/Explore"), "Settings". **Function:** one-tap switching; active-tab highlight; badges (unread, likes count). **Deltas:** Tinder adds boost center; Grindr leads with grid + chat; Hinge adds Discover/Standouts. **FWBer:** identical tab set/order in standard mode; Local Pulse / Wingman entry points hidden in advanced (`localPulse`, `wingmanAi`).

### 7.2 Onboarding / signup
- **Intent:** create account + set preferences fast. **Placement:** full-screen step wizard. **Copy:** step titles + "Continue" primary button. **Function:** email/phone/SSO → DOB → gender → location permission → photos → bio/prompts → preferences (age range, distance, gender sought); validation, progress bar, skip-where-allowed. **Deltas:** Hinge leads with prompts; OkCupid adds questions; Feeld adds desires + couple-linking. **FWBer:** same step order + fields; "Continue with Google/Apple"; AI-avatar studio is advanced-only (`aiAvatars`) — standard onboarding collects real photos like competitors.

### 7.3 Profile (view + edit)
- **Intent:** represent the person. **Placement:** photo carousel (1st photo dominant) → name/age headline → distance → badges (verified) → bio → prompts → tags → work/education/height. **Function:** tap-through photos; like/message CTA; edit mode with add/remove. **Deltas:** Hinge prompt blocks; OkCupid question summaries; Feeld desire chips + blur states. **FWBer:** identical field set + layout in standard mode; verified checkmark maps to photo-verification for parity (`zkIdentity` is the advanced, stronger verification).

### 7.4 Discovery (core surface)
- **Intent:** browse/decide on people nearby. **Placement:** center stage. **Copy:** name/age overlay, distance line, action row. **Function:** gesture + button decisions, deck refill, end-card. **Deltas:** deck (Tinder/Bumble/Hinge/OkCupid) vs. grid (Grindr) vs. prompt cards (Hinge/Standouts). **FWBer:** standard = **Tinder-style swipe deck with real photos and "N mi away"**; grid and prompt-like are Phase 4 variants; match-% badge shown only in advanced (`compatibilityMatching`).

### 7.5 Matching + likes
- **Intent:** confirm mutual interest; see interest received. **Placement:** full-screen "It's a Match!" modal; likes queue tab/grid. **Copy:** "It's a Match!", "Send message", "Keep swiping", "N people like you". **Function:** create match on mutual interest; unmatch; (premium) unblur likes. **FWBer:** identical modal + list; the no-rejection mutual-interest narrative stays behind `noRejectionModel` (standard shows the conventional like/match flow).

### 7.6 Messaging
- **Intent:** converse after match. **Placement:** inbox list (avatar, last-message preview, unread dot) → thread (bubbles, timestamps, composer: text / GIF / photo / voice / video call). **Copy:** "Send a message", "Say hi", typing dots, "Seen". **Function:** send/receive, media, typing indicators, read receipts, unsend, report; opening-move gate (Bumble); expiry timers (Bumble). **FWBer:** standard inbox/thread/composer identical to the mainstream; E2E-encryption badge + confessional voice mode + intimacy gates are advanced (`intimacyTiers`).

### 7.7 Filters & search
- **Intent:** narrow the pool. **Placement:** filter sheet (bottom sheet on mobile, sidebar/modal on web). **Copy:** "Age", "Distance", "Show me", "Verified only", "Online now", "Reset". **Function:** dual-handle sliders, segmented toggles, apply/reset, live result count. **FWBer:** identical filter set + slider UX; ZK-proof-backed proximity options advanced (`fuzzyZkLocation`).

### 7.8 Monetization
- **Intent:** convert. **Placement:** paywall with tier cards + feature comparison + boost/super-like upsells. **Copy:** tier names ("Plus", "Gold", "Platinum" equivalents), "See who likes you", "Manage subscription". **Function:** Stripe/StoreKit purchase, restore purchases, entitlement gating. **FWBer:** same tier-card layout over the token + Stripe economy; Solana wallet/bounties/gifts are advanced (`tokenEconomy`).

### 7.9 Settings & safety
- **Intent:** control account + feel safe. **Placement:** settings list + safety center. **Copy:** "Account", "Privacy — show distance, incognito, read receipts", "Notifications", "Help", "Log out", "Delete account", "Block & report". **Function:** toggles, block/report flow, data export/delete, photo verification. **FWBer:** identical taxonomy + block/report + photo-verify affordance; geo-spoof warnings, safe walk, panic, AR ghost nav advanced (`ghostSafety`).

---

## 8. Layout ordering rule (all surfaces)

Per the program mandate: navigation and controls are ordered by **frequency of use × task criticality**:

1. **Primary zone:** discovery deck (highest frequency) → likes/matches → messages.
2. **Secondary zone:** profile, search/Explore, filters (contextual entry points).
3. **Tertiary drawer:** settings, safety center, monetization (high value but low frequency), admin/edge cases.
4. **Advanced drawer:** all `useParity()`-gated superior surfaces — visible only when `superiorMode` or a per-feature flag is on.

Variant experimentation (compact vs. guided vs. command-driven; deck vs. grid vs. prompt-cards) is Phase 4 work; every variant must satisfy this ordering rule and the zero-ambiguity affordance rule (truthful actions, clear labels, tooltips on icon buttons and disabled states).

---

## 9. Open items

- [ ] Pixel/copy verification pass against live competitor apps before visual-fidelity work (this audit documents stable structure; exact glyphs/copy drift).
- [ ] Hinge "We Met" feedback loop: confirm FWBer telemetry wiring surface.
- [ ] Bumble mode-switcher variant: decide Date/Friends/Networking mode names for FWBer (Phase 4).
- [ ] Feeld paired-account parity: confirm scope against FWBer `intimacyTiers` (avoid duplicating advanced features in the parity layer).
