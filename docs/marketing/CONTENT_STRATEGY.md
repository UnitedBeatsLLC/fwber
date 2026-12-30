> **Dated snapshot (noted Dec 29, 2026):** this playbook's 'Current State' and stack lines (Laravel 12 / PHP 8.4, Pusher/Echo, founder-only user count) describe an earlier era. FWBer is all-TypeScript in production at v2.3.166, and its user/revenue state of record is the root `PROJECT_STATUS.md` (no paying customers; $0 revenue to date). Treat the strategy content as the marketing lane's historical playbook.

# FWBER CONTENT STRATEGY & USER ACQUISITION PLAYBOOK

## Executive Summary

**Current State:** 1 user (founder) in Detroit  
**Goal:** 500 active users in Detroit metro within 90 days  
**Strategy:** Hyper-local guerrilla marketing + viral product features + builder-in-public content

---

## Part 1: The Cold Start Problem

Dating apps face the ultimate chicken-and-egg: nobody joins an empty app, but you can't fill an app without users. Here's how we solve it.

### Phase 1: Seed Population (Week 1-2)

**Action Items:**
1. Recruit 10-20 real friends/acquaintances to create profiles
2. Post in local Facebook groups asking for "beta testers"
3. Reach out to sex-positive community leaders in Detroit

**Scripts:**

> "Hey [Name], I built a dating app and need honest beta testers. It's privacy-focused and open-source. Can I get you to try it for a week and give feedback? I'll buy you coffee."

> "Looking for 20 brave souls in Detroit to beta test a new dating app. It's free, privacy-first, and I need brutally honest feedback. DM me if interested."

---

## Part 2: Free Marketing Channels

### A. Reddit Strategy

**Target Subreddits:**
- r/Detroit (345k members)
- r/Michigan (380k members)
- r/OnlineDating (200k members)
- r/Tinder (6.5M members)
- r/datingoverthirty (400k members)
- r/polyamory (300k members)
- r/BDSMcommunity (400k members)
- r/opensource (900k members)

**Rules:**
- Never spam - provide value first
- Comment on existing threads before posting
- Build karma in each subreddit for 1-2 weeks first
- Post during peak hours (9-11am EST, 7-9pm EST)

#### Example Reddit Posts

**Post 1: r/Detroit (Launch Announcement)**
```
Title: I built a privacy-first dating app for Detroit - looking for beta testers

Hey r/Detroit,

I'm a local developer who got frustrated with dating apps selling our data and showing us the same 50 people forever. So I built my own.

fwber.online is:
- Privacy-first (your photos never touch our servers unencrypted)
- Open-source (you can literally see the code)
- Location-based but fuzzy (we never know your exact location)
- Free (no paywall to see who likes you)

I'm looking for 50 Detroit-area beta testers to try it out and give honest feedback. In exchange, you get:
- Founding member status
- 100 free tokens (normally $10)
- Direct line to me for feature requests

If you're tired of Tinder/Hinge/Bumble, give it a shot: fwber.online

Happy to answer any questions about the tech, privacy approach, or why I built this.
```

**Post 2: r/OnlineDating (Value-First)**
```
Title: I analyzed why dating apps feel so broken - here's what I found

After building my own dating app (yes, really), I learned why the big apps feel so frustrating:

1. **They profit from your loneliness** - Tinder makes more money when you DON'T find a match. Subscription model incentivizes keeping you single.

2. **Your data is the product** - Match Group (Tinder, Hinge, OkCupid) sells your preferences, photos, and messages to advertisers.

3. **The algorithm buries you** - New users get boosted, then slowly hidden to push you toward paid features.

4. **Fake profiles boost engagement** - They don't remove bots fast because bots make the app feel "active."

I built an open-source alternative that flips these incentives. Not here to promote it, just wanted to share what I learned from the inside.

Anyone else notice these patterns?
```

**Post 3: r/opensource**
```
Title: I open-sourced my dating app - here's the tech stack and what I learned

Built a privacy-first dating app over the past 6 months. Decided to open-source it because I think dating apps shouldn't be black boxes.

**Stack:**
- Backend: Laravel 12 / PHP 8.4
- Frontend: Next.js 14 / React 18 / TypeScript
- Database: MySQL 8 with spatial extensions
- Real-time: Pusher/Laravel Echo

**Privacy Features:**
- Location fuzzing (+/- 100m randomization)
- Client-side face blurring before upload
- E2E encrypted messaging (coming soon)
- AI-generated avatars so you can browse anonymously

**Repo:** github.com/[repo-link]

Learned a ton about geospatial queries, real-time systems, and building viral loops. Happy to discuss architecture decisions.
```

**Post 4: r/polyamory or r/BDSMcommunity**
```
Title: Finally, a dating app that doesn't judge your lifestyle

Most dating apps are built for monogamous, vanilla relationships. Tried to find something that actually works for ENM/kink folks without feeling sketchy.

Ended up building my own. Key features for our community:
- Privacy-first (your photos are encrypted, your location is fuzzy)
- No judgmental algorithms
- Vouching system (friends verify you're legit)
- Group matching (for triads/moresomes)

Looking for beta testers in the Detroit area. Free to use, just want honest feedback.

fwber.online
```

---

### B. Twitter/X Strategy

**Content Pillars:**
1. Builder-in-public updates (30%)
2. Dating app critique/commentary (30%)
3. Privacy/tech education (20%)
4. Memes/humor (20%)

#### Example Tweets

**Builder-in-Public Thread:**
```
🧵 I'm building a dating app to compete with Tinder.

Here's Day 1:
- 1 user (me)
- 0 matches (ouch)
- 0 revenue
- 1 dream

Follow along as I try to solve the hardest cold-start problem in tech.
```

```
Day 7 update:
- 12 users
- 3 matches
- Still $0
- Learned: Nobody wants to be first on a dating app

Trying guerrilla marketing this week. Wish me luck.
```

**Dating App Commentary:**
```
Dating apps don't want you to find love.

Think about it:
- Tinder makes $0 when you delete the app
- They profit from your loneliness
- The algorithm hides good matches behind paywalls

That's why I'm building an open-source alternative.
```

```
Hot take: Your dating profile data is worth more than your bank account.

Tinder knows:
- Your type
- Your insecurities  
- Your location history
- Your conversation patterns

And they sell all of it.

This is why I made my app open-source. Check the code yourself.
```

**Meme/Humor:**
```
Dating app tier list:

S: Meeting someone in real life
A: Being set up by friends
B: fwber (I'm biased)
C: Hinge
D: Bumble
F: Tinder
F-: Plenty of Fish

Fight me in the replies.
```

---

### C. TikTok/YouTube Shorts Strategy

**Video Concepts:**

1. **"I'm building a Tinder competitor - Day 1"**
   - Show your setup, the empty dashboard, the vision
   - Hook: "What's crazier - building a dating app or thinking I can beat Tinder?"

2. **"Why dating apps are scams (from someone who built one)"**
   - Explain the business model that profits from loneliness
   - Hook: "Dating apps don't want you to find love. Here's why."

3. **"I got myself on local news wearing a dating app shirt"**
   - Document the attempt
   - Hook: "Free marketing hack that actually works"

4. **"Rating my own dating app 1 star"**
   - Brutally honest review of your own product
   - Hook: "I built this and even I hate these parts"

5. **"My dating app has 1 user and it's me"**
   - Raw, vulnerable content
   - Hook: "This is either the beginning of something big or the most public failure ever"

---

### D. Local Detroit Marketing

**Target Venues:**
- Ferndale: Rosie O'Grady's, The Loving Touch, Otus Supply
- Royal Oak: Gusoline Alley, Fifth Avenue
- Detroit: Batch Brewing, UFO Factory
- Ann Arbor: Necto (LGBTQ+ night), Live

**Target Events:**
- Motor City Pride (June)
- Ferndale Pride (October)
- Local comedy shows
- Speed dating events (hand out cards)
- Lifestyle clubs (The Works, etc.)

**Physical Marketing:**
1. **Bathroom Flyers** - Simple QR code + "Tired of Tinder? fwber.online"
2. **Stickers** - Small logo stickers on poles (technically illegal, be careful)
3. **Coasters** - Partner with bars to put branded coasters on tables

**Flyer Copy:**
```
┌─────────────────────────────────┐
│                                 │
│     DATING APPS ARE BROKEN      │
│                                 │
│     We built a better one.      │
│                                 │
│     ✓ Actually free             │
│     ✓ Privacy-first             │
│     ✓ Open-source               │
│     ✓ Made in Detroit           │
│                                 │
│     [QR CODE]                   │
│                                 │
│     fwber.online                    │
│                                 │
└─────────────────────────────────┘
```

---

### E. Press & Media

**Local Targets:**
- Metro Times (has dating/sex column)
- Detroit Free Press tech section
- Crain's Detroit Business
- Local radio morning shows
- Local TV tech segments (WDIV, WXYZ)

**Pitch Email:**
```
Subject: Detroit developer builds open-source dating app to take on Tinder

Hi [Name],

I'm a Detroit-based developer who got frustrated with dating apps selling our data. So I built my own - and made it open-source so anyone can verify we're not being creepy.

fwber.online is now live with [X] Detroit users and growing. Some angles that might interest your readers:

1. **Local tech story** - Built entirely in Detroit, for Detroiters first
2. **Privacy angle** - We never see your photos unencrypted, unlike Tinder/Hinge
3. **Open-source dating** - First dating app where you can read the code
4. **David vs Goliath** - Taking on Match Group's monopoly

Happy to do an interview, demo the app, or provide any other info.

Best,
[Name]
fwber.online
```

---

## Part 3: Product-Led Viral Features (Already Built!)

### Existing Viral Loops

| Feature | Status | Viral Mechanism |
|---------|--------|-----------------|
| **AI Roast** | ✅ Live | Users share roast images on social |
| **Vouch System** | ✅ Live | Friends verify users, get prompted to join |
| **Referral Codes** | ✅ Live | Both parties get 50 tokens |
| **Share to Unlock** | ✅ Live | Gate premium content behind shares |
| **Golden Tickets** | ✅ Live | New users get 3 invites to give away |
| **Matchmaker Bounty** | ✅ Live | Earn rewards for setting up friends |

### Optimization Opportunities

1. **Make Roast page the homepage for non-logged-in users**
   - Current: Marketing landing page
   - Better: "Roast your profile" as primary CTA

2. **Add share buttons EVERYWHERE**
   - After every achievement unlock
   - After every match
   - After profile completion

3. **Gamify the referral leaderboard**
   - Show top referrers publicly
   - Offer prizes (premium time, tokens)

---

## Part 4: The T-Shirt Strategy (Yes, Seriously)

**Concept:** Get on local TV wearing fwber merch

**Execution:**
1. Order simple black t-shirt with "fwber.online" in the gradient logo
2. Go to Lions/Tigers/Red Wings games
3. Position yourself behind reporters doing live shots
4. Attend public events (festivals, protests, etc.) in the shirt
5. Call into local radio shows, mention the app

**Why it works:**
- One viral moment = tens of thousands of impressions
- People Google weird things they see on TV
- It's memorable and scrappy

---

## Part 5: Partnership Strategy

### Tier 1: Sex-Positive Businesses
- Adult toy shops (Noir Leather in Royal Oak)
- Lingerie stores
- Lifestyle clubs

**Pitch:** "We'll feature your store in our 'Local Deals' section for free. In exchange, put our flyers at your register."

### Tier 2: Influencers/Creators
- Local sex educators
- Relationship podcasters
- OnlyFans creators in Detroit area

**Pitch:** "We'll give your followers 100 free tokens if they sign up with your code. You get 50 tokens per signup."

### Tier 3: Venues (Use Built-in Merchant Features!)
- Bars/clubs
- Event venues
- Hotels

**Pitch:** "Our app has a merchant dashboard. List your venue for free, offer promotions to our users, drive foot traffic."

---

## Part 6: Content Calendar (First 30 Days)

| Day | Platform | Content Type | Topic |
|-----|----------|--------------|-------|
| 1 | Twitter | Thread | "I'm building a Tinder competitor - Day 1" |
| 2 | Reddit | r/Detroit | Beta tester recruitment post |
| 3 | TikTok | Video | "My dating app has 1 user" |
| 4 | Twitter | Tweet | Dating app critique |
| 5 | Instagram | Story | Behind the scenes coding |
| 6 | Twitter | Tweet | User milestone (10 users!) |
| 7 | Reddit | r/OnlineDating | Value-first analysis post |
| 8 | TikTok | Video | "Why dating apps are scams" |
| 9 | Twitter | Thread | Week 1 recap |
| 10 | Local | Hand out flyers at event |
| 11 | Twitter | Tweet | Feature spotlight (Vouch system) |
| 12 | Reddit | r/opensource | Tech stack post |
| 13 | TikTok | Video | "Rating my own app 1 star" |
| 14 | Twitter | Thread | Week 2 recap |
| 15 | Email | Metro Times | Press pitch |
| 16 | Twitter | Tweet | Meme/humor |
| 17 | Instagram | Reel | App walkthrough |
| 18 | Reddit | r/polyamory | Community-specific post |
| 19 | Twitter | Tweet | Privacy feature highlight |
| 20 | TikTok | Video | User testimonial (if available) |
| 21 | Twitter | Thread | Week 3 recap |
| 22 | Local | Partner with venue |
| 23 | Twitter | Tweet | Milestone celebration |
| 24 | Reddit | r/datingoverthirty | Value post |
| 25 | TikTok | Video | "I tried to get on TV" |
| 26 | Twitter | Tweet | Feature request from users |
| 27 | Instagram | Story | Day in the life |
| 28 | Twitter | Thread | Month 1 recap with numbers |
| 29 | Email | Crain's Detroit | Press pitch |
| 30 | TikTok | Video | "30 days of building" compilation |

---

## Part 7: Metrics to Track

### Weekly KPIs
- New signups
- Daily active users (DAU)
- Messages sent
- Matches made
- Shares (roast, referral, vouch links)

### Viral Metrics
- K-factor (viral coefficient) - Target: >1.0
- Referral conversion rate - Target: >10%
- Share-to-signup rate - Target: >5%

### Channel Performance
- Reddit: Post views, comments, signups via UTM
- Twitter: Impressions, profile visits, link clicks
- TikTok: Views, shares, profile visits

---

## Part 8: Budget (Bootstrapped)

| Item | Cost | Priority |
|------|------|----------|
| Domain (fwber.online) | $15/year | ✅ Done |
| Hosting | ~$50/month | ✅ Done |
| T-shirts (10x) | ~$150 | High |
| Flyers (500x) | ~$50 | High |
| Stickers (1000x) | ~$100 | Medium |
| Bar coasters (500x) | ~$200 | Medium |
| Metro Times ad (1x) | ~$300 | Low |
| Reddit ads test | ~$100 | Low |

**Total Bootstrap Budget: ~$500-1000**

---

## Part 9: What NOT To Do

### Illegal/Risky
- ❌ Robocalling (TCPA fines up to $43k/call)
- ❌ Spam emails (CAN-SPAM violations)
- ❌ Buying email lists
- ❌ Fake reviews
- ❌ Graffiti (vandalism charges)

### Ineffective
- ❌ Generic social media posts without value
- ❌ Posting the same thing across all platforms
- ❌ Paying for followers/likes
- ❌ Cold DMing people to download

### Brand-Damaging
- ❌ Being pushy or desperate
- ❌ Negative attacks on competitors
- ❌ Misleading claims
- ❌ Spamming communities

---

## Part 10: Success Criteria

### 30-Day Goals
- [ ] 50 registered users
- [ ] 10 daily active users
- [ ] 1 local press mention
- [ ] 3 venue partnerships
- [ ] 100 Twitter followers

### 90-Day Goals
- [ ] 500 registered users
- [ ] 50 daily active users
- [ ] K-factor > 0.5
- [ ] 5 press mentions
- [ ] 10 venue partnerships
- [ ] Break-even on marketing spend

### 1-Year Vision
- 5,000 Detroit users
- Expand to Ann Arbor, Grand Rapids
- $1,000 MRR from premium subscriptions
- Sustainable viral growth (K > 1)

---

## Part 11: Viral Campaign - "Rate My Pussy"

### Concept
A bait-and-switch viral campaign where users upload photos of their **cats** to be rated by the community. The provocative name drives clicks, the wholesome content drives shares.

### Why It Works
1. **Clickbait that delivers** - People click expecting one thing, get delighted by cats
2. **Instantly shareable** - "OMG you have to see this site"
3. **Safe for all platforms** - It's literally just cats
4. **Meme potential** - Screenshots will spread organically
5. **Low barrier to entry** - Everyone has a cat photo
6. **Funnels to main app** - "While you're here, check out our dating app..."

### Execution

**Landing Page:** `fwber.online/rate-my-pussy` or `ratemypussy.fwber.online`

**Features:**
- Upload cat photo
- Rate other cats (1-10 or Tinder-style swipe)
- Leaderboard of top-rated cats
- Share your cat's score to social
- "Find humans to date too →" CTA at bottom

**UI Copy:**
```
RATE MY PUSSY
Upload your cat. Get rated. Judge others.

[Upload Photo Button]

Top Rated Pussies This Week:
1. Mr. Whiskers - 9.7/10 ⭐
2. Princess Fluffybottom - 9.5/10
3. Chairman Meow - 9.3/10

---

Looking for humans instead?
fwber is a privacy-first dating app.
[Try fwber →]
```

### Social Media Campaign

**TikTok/Reels Hook:**
```
"I made a website called Rate My Pussy..."
*pause for effect*
"...it's for cats."
*show cute cat photos being rated*
"Link in bio"
```

**Twitter:**
```
Just launched ratemypussy.com

It's exactly what you think it is.

(It's cats. It's rating cats. Get your mind out of the gutter.)

[link]
```

**Reddit Post (r/cats, r/funny):**
```
Title: I built a website called "Rate My Pussy" and it's exactly what you think

...it's for rating cats.

My mass marketed dating app is called fwber and we added this
as a joke feature. Now it's getting more traffic than the actual dating app.

Rate your cat: fwber.online/rate-my-pussy
```

### Technical Implementation

**Option A: Standalone page**
- Simple React page at `/rate-my-pussy`
- Uses existing photo upload infrastructure
- Separate "cat" content type in database

**Option B: Full mini-app**
- Subdomain: `cats.fwber.online`
- Full leaderboard, commenting, sharing
- Account optional (rate without signup, upload requires account)

### Metrics to Track
- Page visits
- Photo uploads
- Ratings given
- Social shares
- Conversion to main app signup

### Risk Mitigation
- **Content moderation** - Auto-reject non-cat images (use existing media analysis)
- **Domain reputation** - Keep on subdomain if worried about main domain
- **Platform bans** - The wholesome twist should protect us, but have backup domains

### Timeline
- Day 1: Build basic page (2-4 hours)
- Day 2: Test with friends
- Day 3: Soft launch on Twitter
- Day 4-7: Monitor, iterate, scale if working

### Budget: $0
Uses existing infrastructure. Just needs a new page.

---

## Appendix: Quick Reference

### Key URLs
- App: https://fwber.online
- Roast Tool: https://fwber.online/roast
- Register: https://fwber.online/register
- GitHub: https://github.com/[repo]

### Social Handles (Claim These!)
- Twitter: @fwber_me or @fwberapp
- Instagram: @fwber.online
- TikTok: @fwber
- Reddit: u/fwber_official

### Hashtags
- #fwber
- #DetroitDating
- #PrivacyFirst
- #OpenSourceDating
- #DatingAppAlternative

---

*Last Updated: January 2026*
*Document Owner: fwber Founding Team*
