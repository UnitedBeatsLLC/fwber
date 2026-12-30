// Global BigInt JSON serializer — converts all BigInt to Number for API responses
(BigInt.prototype as any).toJSON = function () {
	return Number(this);
};

import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import * as dotenv from "dotenv";
import { createServer } from "http";
import { getAppVersion } from "./lib/version.js";
import emailRoutes from "./routes/email.js";

import authRoutes, { twoFactorRouter } from "./routes/auth.js";
import analyticsRoutes from "./routes/analytics.js";
import dashboardRoutes from "./routes/dashboard.js";
import profileRoutes from "./routes/profile.js";
import notificationRoutes from "./routes/notifications.js";
import safetyRoutes from "./routes/safety.js";
import matchesRoutes from "./routes/matches.js";
import photosRoutes from "./routes/photos.js";
import topicsRoutes from "./routes/topics.js";
import verificationRoutes from "./routes/verification.js";
import telemetryRoutes from "./routes/telemetry.js";
import physicalProfileRoutes from "./routes/physical-profile.js";
import friendsRoutes from "./routes/friends.js";
import relationshipLinksRoutes from "./routes/relationship-links.js";
import unitsRoutes from "./routes/units.js";
import vouchRoutes from "./routes/vouch.js";
import eventsRoutes from "./routes/events.js";
import locationRoutes from "./routes/location.js";
import wingmanRoutes from "./routes/wingman.js";
import publicRoutes from "./routes/public.js";
import recommendationsRoutes from "./routes/recommendations.js";
import marketplaceRoutes from "./routes/marketplace.js";
import giftsRoutes from "./routes/gifts.js";
import dealsRoutes from "./routes/deals.js";
import leaderboardRoutes from "./routes/leaderboard.js";
import identityRoutes from "./routes/identity.js";
import groupsRoutes from "./routes/groups.js";
import walletRoutes from "./routes/wallet.js";
import venuesRoutes from "./routes/venues.js";
import venuePortalRoutes from "./routes/venue-portal.js";
import premiumRoutes from "./routes/premium.js";
import userRoutes from "./routes/user.js";
import proximityRoutes from "./routes/proximity.js";
import onboardingRoutes from "./routes/onboarding.js";
import matchingRoutes from "./routes/matching.js";
import videoRoutes from "./routes/video.js";
import referralsRoutes from "./routes/referrals.js";
import boostsRoutes from "./routes/boosts.js";
import contentGenerationRoutes from "./routes/content-generation.js";
import catsRoutes from "./routes/cats.js";
import securityRoutes from "./routes/security.js";
import blocksRoutes from "./routes/blocks.js";
import subscriptionsRoutes from "./routes/subscriptions.js";
import notificationPreferencesRoutes from "./routes/notification-preferences.js";
import hardwareTokensRoutes from "./routes/hardware-tokens.js";
import merchantRoutes from "./routes/merchant.js";
import bountiesRoutes, { matchmakerRouter } from "./routes/bounties.js";
import achievementsRoutes from "./routes/achievements.js";
import scrapbookRoutes from "./routes/scrapbook.js";
import chatroomsRoutes from "./routes/chatrooms.js";
import chatRoutes from "./routes/chat.js";
import bulletinBoardsRoutes from "./routes/bulletin-boards.js";
import burnerLinksRoutes from "./routes/burner-links.js";
import feedbackRoutes from "./routes/feedback.js";
import journalsRoutes from "./routes/journals.js";
import proximityChatroomsRoutes from "./routes/proximity-chatrooms.js";
import audioRoomsRoutes from "./routes/audio-rooms.js";
import reportsRoutes from "./routes/reports.js";
import merchantPortalRoutes from "./routes/merchant-portal.js";
import moderationRoutes from "./routes/moderation.js";
import adminRoutes from "./routes/admin.js";
import messagesRoutes from "./routes/messages.js";
import federationRoutes from "./routes/federation.js";
import webfingerRoutes, { nodeinfoRouter } from "./routes/webfinger.js";
import monitoringRoutes from "./routes/monitoring.js";
import questsRoutes from "./routes/quests.js";
import paymentsRoutes from "./routes/payments.js";
import contactsIntegrationSyncRoutes from "./routes/contacts-integration-sync.js";
import contactsIntegrationRoutes from "./routes/contacts-integration.js";
import shareUnlocksRoutes from "./routes/share-unlocks.js";
import viralContentRoutes from "./routes/viral-content.js";
import configRoutes from "./routes/config.js";
import healthRoutes from "./routes/health.js";
import iceBreakersRoutes from "./routes/ice-breakers.js";
import settingsRoutes from "./routes/settings.js";
import trustScoreRoutes from "./routes/trust-score.js";
import governanceRoutes from "./routes/governance.js";
import economyRoutes from "./routes/economy.js";
import contentUnlocksRoutes from "./routes/content-unlocks.js";
import promotionsRoutes from "./routes/promotions.js";
import avatarRoutes from "./routes/avatar.js";
import rateLimitsRoutes from "./routes/rate-limits.js";
import websocketRoutes from "./routes/websocket.js";
import { requireDateOfBirth } from "./middleware/dob-gate.js";
import { isScannerProbePath } from "./lib/scanner-guard.js";
import { captureException, initSentry } from "./lib/sentry.js";
import prisma from "./lib/prisma.js";
import { setupSocketIO } from "./socket.js";

dotenv.config({ quiet: true });

// Backend error telemetry (zero-dep envelope reporter; no-ops without DSN).
initSentry();

const app = express();

// The app sits behind local nginx (same box). Trusting only the loopback proxy
// makes `req.ip` reflect the REAL client (nginx appends it to X-Forwarded-For)
// instead of 127.0.0.1 — essential for per-IP rate limiting to work at all.
// 'loopback' is deliberately narrow: direct connections cannot spoof headers.
app.set("trust proxy", "loopback");
const port = process.env.PORT || 4003;
const httpServer = createServer(app);

// Initialize Socket.io
setupSocketIO(httpServer);

// Middleware
app.use(
	cors({
		origin: [
			"https://www.fwber.online",
			"https://fwber.online",
			"https://www.fwber.com",
			"https://fwber.com",
			"http://localhost:3000",
		],
		credentials: true,
		methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
		allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
	}),
);
app.use(
	helmet({
		contentSecurityPolicy: {
			directives: {
				defaultSrc: ["'self'"],
				scriptSrc: [
					"'self'",
					"'unsafe-inline'",
					"'unsafe-eval'",
					"https://unpkg.com",
				],
				styleSrc: [
					"'self'",
					"'unsafe-inline'",
					"https://unpkg.com",
					"https://fonts.googleapis.com",
				],
				imgSrc: [
					"'self'",
					"data:",
					"blob:",
					"https://*.tile.openstreetmap.org",
					"https://unpkg.com",
					"https://*.fwber.online",
					"https://*.cloudinary.com",
				],
				fontSrc: ["'self'", "https://fonts.gstatic.com"],
				connectSrc: [
					"'self'",
					"https://*.fwber.online",
					"https://openrouter.ai",
					"https://api.openai.com",
				],
			},
		},
	}),
);
app.use(morgan("dev"));
// Parse JSON bodies — skip for multipart/form-data (file uploads)
app.use(
	express.json({
		verify: (req, _res, buf) => {
			// Only parse if content-type is JSON; skip multipart
			if (req.headers["content-type"]?.startsWith("multipart/")) return;
			(req as any)._rawBody = buf;
		},
	}),
);

// Catch malformed JSON payloads cleanly (e.g. automated internet probes sending
// raw text with `Content-Type: application/json`) instead of emitting unhandled
// `SyntaxError` stack traces into PM2 error logs.
app.use(
	(
		err: any,
		_req: express.Request,
		res: express.Response,
		next: express.NextFunction,
	) => {
		if (err instanceof SyntaxError && "body" in err) {
			return res.status(400).json({ error: "Invalid JSON payload" });
		}
		return next(err);
	},
);

// Serve uploaded photos as static files
import path from "path";
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "uploads");
app.use("/uploads", express.static(UPLOAD_DIR));

// Missing-upload fallback (v2.3.37): production lost upload files (TODO.md
// "Photo Migration"), but historical DB rows still reference /uploads/<file>.
// Without this handler those requests fell through to the JSON catch-all
// (HTTP 200 `[]`) or 404, which made the Next.js /_next/image optimizer return
// 500s and surfaced broken images everywhere. Serving a valid placeholder PNG
// with HTTP 200 keeps the whole image pipeline healthy regardless of file
// state. express.static (above) takes precedence whenever a real file exists,
// so a future backup restore needs no code change. Non-image requests (e.g.
// voice_intro audio) fall through to a normal 404 instead of a bogus PNG.
import {
	MISSING_UPLOAD_PNG,
	shouldServeUploadPlaceholder,
} from "./lib/missingUploadPlaceholder.js";
app.use("/uploads", (req, res, next) => {
	if (req.method !== "GET" && req.method !== "HEAD") return next();
	if (!shouldServeUploadPlaceholder(req.path)) return next();
	// Short cache so restored files replace placeholders quickly.
	res.setHeader("Cache-Control", "public, max-age=300");
	res.setHeader("X-Upload-Missing", "1");
	res.type("png");
	res.send(MISSING_UPLOAD_PNG);
});

// Ruling 1c hard gate (Robert, Dec 18, 2026): a member account with no
// date of birth on file gets 403 `dob_required` from every authenticated
// app endpoint except the exempt cure paths (auth, DOB submission,
// onboarding status, config/health/public). Mounted globally BEFORE the
// route mounts because `authenticate` runs per-route — see
// src/middleware/dob-gate.ts for the full exempt list and rationale.
app.use("/api", requireDateOfBirth);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/integrations/contacts/data", contactsIntegrationSyncRoutes);
app.use("/api/integrations/contacts", contactsIntegrationRoutes);

app.use("/api/email", emailRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/users", profileRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/safety", safetyRoutes);
app.use("/api/matches", matchesRoutes);
app.use("/api/photos", photosRoutes);
app.use("/api/topics", topicsRoutes);
app.use("/api/verification", verificationRoutes);
app.use("/api/telemetry", telemetryRoutes);
app.use("/api/physical-profile", physicalProfileRoutes);
app.use("/api/friends", friendsRoutes);
app.use("/api/relationship-links", relationshipLinksRoutes);
app.use("/api/units", unitsRoutes);
app.use("/api/relationship-tiers", matchesRoutes); // alias - tiers served from matches route
app.use("/api/trust-score", trustScoreRoutes);
app.use("/api/vouch", vouchRoutes);
app.use("/api/events", eventsRoutes);
app.use("/api/location", locationRoutes);
app.use("/api/wingman", wingmanRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/viral-content", viralContentRoutes);
app.use("/api/recommendations", recommendationsRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/gifts", giftsRoutes);
app.use("/api/deals", dealsRoutes);
app.use("/api/leaderboard", leaderboardRoutes);
app.use("/api/identity", identityRoutes);
app.use("/api/groups", groupsRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/venues", venuesRoutes);
app.use("/api/venue", venuePortalRoutes);
app.use("/api/premium", premiumRoutes);
app.use("/api/user", userRoutes);
app.use("/api/proximity", proximityRoutes);
app.use("/api/onboarding", onboardingRoutes);
app.use("/api/matching", matchingRoutes);
app.use("/api/video", videoRoutes);
app.use("/api/video-calls", videoRoutes); // alias for frontend compatibility
app.use("/api/referrals", referralsRoutes);
app.use("/api/boosts", boostsRoutes);
app.use("/api/content", contentGenerationRoutes);
app.use("/api/content-generation", contentGenerationRoutes);
app.use("/api/cats", catsRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/blocks", blocksRoutes);
app.use("/api/subscriptions", subscriptionsRoutes);
app.use("/api/notification-preferences", notificationPreferencesRoutes);
app.use("/api/hardware-tokens", hardwareTokensRoutes);
app.use("/api/merchant", merchantRoutes);
app.use("/api/bounties", bountiesRoutes);
app.use("/api/achievements", achievementsRoutes);
app.use("/api/scrapbook", scrapbookRoutes);
app.use("/api/chatrooms", chatroomsRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/bulletin-boards", bulletinBoardsRoutes);
app.use("/api/burner-links", burnerLinksRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/journals", journalsRoutes);
app.use("/api/proximity-chatrooms", proximityChatroomsRoutes);
app.use("/api/conference-pulse", proximityChatroomsRoutes); // alias for frontend compatibility
app.use("/api/audio-rooms", audioRoomsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/merchant-portal", merchantPortalRoutes);
app.use("/api/moderation", moderationRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/messages", messagesRoutes);
app.use("/api/federation", federationRoutes);
// RFC 7033 discovery: must live at the root /.well-known path (no /api prefix)
// or remote ActivityPub servers cannot find fwber users.
app.use("/.well-known", webfingerRoutes);
app.use("/nodeinfo", nodeinfoRouter);
app.use("/api/monitoring", monitoringRoutes);
app.use("/api/quests", questsRoutes);
app.use("/api/config", configRoutes);
app.use("/api/health", healthRoutes);
app.use("/api/ice-breakers", iceBreakersRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/share-unlocks", shareUnlocksRoutes);
app.use("/api/share-unlock", shareUnlocksRoutes); // singular alias for ProfileViewModal & ShareToUnlock
app.use("/api/content-unlocks", contentUnlocksRoutes);
app.use("/api/economy", economyRoutes);
app.use("/api/promotions", promotionsRoutes);
app.use("/api/avatar", avatarRoutes);
app.use("/api/matchmaker", matchmakerRouter);
app.use("/api/payments", paymentsRoutes);
app.use("/api/governance", governanceRoutes);
app.use("/api/two-factor-challenge", twoFactorRouter);
app.use("/api/rate-limits", rateLimitsRoutes);
app.use("/api/websocket", websocketRoutes);

// Note: Inbound RFC 7033 WebFinger (`/.well-known/webfinger`) and NodeInfo
// (`/.well-known/nodeinfo`) are served by `webfingerRoutes` above with full
// domain allowlisting and `application/jrd+json` content-type headers.

// Catch-all for unmatched /api/* routes:
// 1. Reject automated internet vulnerability scanner probes (`.env`, `.git`,
//    `.sql`, `/v1/namespaces/*/secrets`, `/wp-admin`, traversal `..`, etc.)
//    with a real `404` so scanners stop treating the host as a false-positive hit.
// 2. Return a safe JSON default (`[]`) for benign unmounted GET routes so
//    experimental read-only UI widgets do not crash on an empty list.
// 3. Unknown MUTATIONS now return a real 404. (2026-12-09, v2.3.132: previously
//    every unmounted POST/PUT/PATCH/DELETE answered `200 {"success":true}`.)
//    That was a silent-write hazard: a typo'd path for a refund, subscription
//    cancel, delete-account, redeem or token transfer told the user "Success!"
//    while nothing happened, and the fake 200 was indistinguishable from a real
//    one in logs, metrics and monitoring. A widget rendering empty data still
//    works; a widget silently faking a successful write is what actually breaks
//    users. Any experimental stub that genuinely needs write semantics should be
//    mounted explicitly rather than defaulting every unknown write to success.
app.use("/api", (req, res) => {
	if (isScannerProbePath(req.originalUrl || req.url || req.path)) {
		res.setHeader("Cache-Control", "no-store");
		return res.status(404).json({ error: "Not found" });
	}
	if (req.method === "GET" || req.method === "HEAD") {
		return res.json([]);
	}
	res.setHeader("Cache-Control", "no-store");
	return res.status(404).json({
		error: "Not found",
		method: req.method,
		path: req.originalUrl || req.url || req.path,
	});
});

// Unhandled route errors: report to Sentry, answer JSON (never HTML).
app.use(
	(
		err: any,
		_req: express.Request,
		res: express.Response,
		_next: express.NextFunction,
	) => {
		captureException(err);
		// Suppress noisy Prisma P2025 (record not found on update) — known race
		// condition in background streak/check-in tasks. Log at debug level instead.
		const msg = err?.message || String(err);
		if (msg.includes("Record to update not found")) {
			console.debug("[server] prisma P2025 (benign race):", msg);
		} else {
			console.error("[server] unhandled error:", msg);
		}
		if (!res.headersSent) {
			res.status(500).json({ error: "Internal server error" });
		}
	},
);

// Health Check
app.get("/health", async (_req, res) => {
	const appVersion = getAppVersion();
	try {
		await prisma.$queryRaw`SELECT 1`;
		res.json({
			status: "ok",
			database: "connected",
			version: "2.0.0-ts",
			app_version: appVersion,
		});
	} catch {
		// Deliberately silent: a health probe must not leak DB internals into the
		// 503 body. The status code alone communicates the failure.
		res
			.status(503)
			.json({
				status: "error",
				database: "disconnected",
				version: "2.0.0-ts",
				app_version: appVersion,
			});
	}
});

// Basic Route for testing
app.get("/", (_req, res) => {
	res.json({
		message: "FWBER TypeScript Backend API v2.0",
		app_version: getAppVersion(),
	});
});

let server: any;
if (process.env.NODE_ENV !== "test") {
	server = httpServer.listen(port, () => {
		console.log(`[server]: Server is running at http://localhost:${port}`);
	});
}

(app as any).close = () => {
	if (server) server.close();
};
export default app;

// Avatar Generation Job Worker (Phase 0 job spine) — guarded in-process
// poller; claims avatar_generation_jobs and routes them through the provider
// interface. No-ops under NODE_ENV=test and AVATAR_JOB_WORKER=off.
import { startAvatarJobWorker } from "./services/AvatarGenerationService.js";
startAvatarJobWorker();

// Autonomous Protocol Heartbeat (Periodic System Integrity Check)
import { MaintenanceService } from "./services/MaintenanceService.js";
if (process.env.NODE_ENV !== "test") {
	setInterval(async () => {
		try {
			await MaintenanceService.performMaintenance();
		} catch {
			// Silent fail for heartbeat — an unhandled rejection here would kill the
			// interval. The 5-minute cadence means a transient failure self-heals on
			// the next tick, so swallowing is intentional and correct.
		}
	}, 300000); // Every 5 minutes
}
