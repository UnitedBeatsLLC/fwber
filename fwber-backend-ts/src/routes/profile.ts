import { Router } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "../lib/prisma.js";
import { filePathToUrl, deletePhotoFiles } from "../lib/photos.js";
import { authenticate } from "../middleware/auth.js";
import { FederationService } from "../services/FederationService.js";
import { checkAndUnlockAchievements } from '../lib/achievements.js';
import {
	enforceDobImmutability,
	normalizeDob,
	dobToDateString,
	DOB_INVALID_MESSAGE,
} from "../lib/dob.js";

const router = Router();
const federationService = new FederationService();

// ─── Zodiac calculation ─────────────────────────────────────────────────────
function getZodiacSign(month: number, day: number): string {
	if ((month === 1 && day >= 20) || (month === 2 && day <= 18))
		return "Aquarius";
	if ((month === 2 && day >= 19) || (month === 3 && day <= 20)) return "Pisces";
	if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return "Aries";
	if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return "Taurus";
	if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return "Gemini";
	if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return "Cancer";
	if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return "Leo";
	if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return "Virgo";
	if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return "Libra";
	if ((month === 10 && day >= 23) || (month === 11 && day <= 21))
		return "Scorpio";
	if ((month === 11 && day >= 22) || (month === 12 && day <= 21))
		return "Sagittarius";
	return "Capricorn";
}

// GET /api/profile - Get current user's profile
router.get("/", authenticate, async (req: any, res) => {
	try {
		const userId = BigInt(req.user.id);
		const user = await prisma.users.findUnique({ where: { id: userId } });
		const profile = await prisma.user_profiles.findFirst({
			where: { user_id: userId },
		});
		const photos = await prisma.photos.findMany({
			where: { user_id: userId, is_private: false },
			orderBy: { is_primary: "desc" },
		});
		if (!profile) {
			res.json({
			id: Number(userId),
				email: user?.email || "",
				email_verified: !!user?.email_verified_at,
				created_at: user?.created_at?.toISOString() || "",
				last_online: user?.last_seen_at?.toISOString() || "",
				profile: null,
				photos,
			});
			return;
		}
		// NOTE: an established-relationship-links query used to run here and was then
		// never returned by GET / — a wasted roundtrip on every profile read. The
		// sibling GET /:id endpoint does surface `relationship_links`, so if this
		// endpoint should too, re-add the query alongside the response fields below.
		// Removed rather than kept as an unused fetch (see git history).

		const p = serialize(profile);
		// Parse JSON fields back to objects
		for (const col of [
			"preferences",
			"looking_for",
			"interests",
			"languages",
			"social_media",
			"sti_status",
			"fetishes",
			"interested_in",
		]) {
			p[col] = parseJsonField(p[col]);
		}

		// Build the nested structure the frontend expects
		const prefs = p.preferences || {};
		let completeness: any = { percentage: 0, required_complete: false, missing_required: [], missing_optional: [], sections: {} };
  try {
    completeness = await calculateProfileCompletenessSummary(userId, profile);
  } catch (e: any) {
    console.warn('[Profile] Completeness calculation error:', e.message);
  }
		res.json({
			id: Number(userId),
			email: user?.email || "",
			email_verified: !!user?.email_verified_at,
			created_at: user?.created_at?.toISOString() || "",
			last_online: user?.last_seen_at?.toISOString() || "",
			profile: {
				display_name: p.display_name,
				avatar_url: p.avatar_url || photos.find((ph: any) => ph.is_primary)?.file_path ? filePathToUrl(photos.find((ph: any) => ph.is_primary)?.file_path) : null,
				bio: p.bio,
				date_of_birth: p.date_of_birth || p.birthdate,
				age:
					p.date_of_birth || p.birthdate
						? Math.floor(
								(Date.now() -
									new Date(p.date_of_birth || p.birthdate).getTime()) /
									(365.25 * 24 * 60 * 60 * 1000),
							)
						: null,
				gender: p.gender,
				pronouns: p.pronouns,
				sexual_orientation: p.sexual_orientation,
				relationship_style: p.relationship_style,
				looking_for: p.looking_for || [],
				interests: p.interests || [],
				location: {
					latitude: p.location_latitude ? Number(p.location_latitude) : null,
					longitude: p.location_longitude ? Number(p.location_longitude) : null,
					max_distance: parseInt(p.location_name) || 25,
					city: p.location_description
						? p.location_description.split(",")[0]?.trim() || ""
						: "",
					state: p.location_description
						? p.location_description.split(",")[1]?.trim() || ""
						: "",
					match_scope: prefs.match_scope || "local",
					search_country: prefs.search_country || "",
					search_city: prefs.search_city || "",
				},
				love_language: p.love_language,
				personality_type: p.personality_type,
				chronotype: p.chronotype || p.sleep_schedule,
				social_media: p.social_media || {},
				communication_style: prefs.communication_style,
				blood_type: p.blood_type,
				sti_status: p.sti_status || {},
				family_plans: p.family_plans,
				relationship_goals: p.relationship_goals,
				languages: p.languages || [],
				zodiac_sign: (() => {
					if (p.zodiac_sign) return p.zodiac_sign;
					const dob = p.date_of_birth || p.birthdate;
					if (!dob) return null;
					const d = new Date(dob);
					return getZodiacSign(d.getMonth() + 1, d.getDate());
				})(),
				drinking_status: p.drinking_status,
				smoking_status: p.smoking_status,
				cannabis_status: p.cannabis_status,
				dietary_preferences: p.dietary_preferences,
				exercise_habits: prefs.exercise,
				sleep_habits: p.sleep_schedule,
				pets: p.has_pets ? ["yes"] : [],
				children: p.has_children ? "yes" : "",
				religion: p.religion,
				political_views: p.political_views,
				voice_intro_url: p.voice_intro_url,
				is_federated: p.is_federated,
				is_confessional_mode: Boolean(prefs.is_confessional_mode),
				is_travel_mode: p.is_travel_mode,
				travel_latitude: p.travel_latitude ? Number(p.travel_latitude) : null,
				travel_longitude: p.travel_longitude
					? Number(p.travel_longitude)
					: null,
				travel_location_name: p.travel_location_name,
				height_cm: p.height_cm,
				body_type: p.body_type,
				hair_color: p.hair_color,
				eye_color: p.eye_color,
				skin_tone: p.skin_tone,
				facial_hair: p.facial_hair,
				fitness_level: p.fitness_level,
				clothing_style: p.clothing_style,
				dominant_hand: p.dominant_hand,
				ethnicity: p.ethnicity,
				occupation: p.occupation || prefs.occupation,
				education: p.education,
				tattoos: p.tattoos === "true" || p.tattoos === true,
				piercings: p.piercings === "true" || p.piercings === true,
				breast_size: p.breast_size || null,
				penis_length_cm: p.penis_length_cm || null,
				penis_girth_cm: p.penis_girth_cm || null,
				fetishes: p.fetishes || [],
				preferences: prefs,
				profile_complete: !!completeness?.required_complete,
				completion_percentage: Number(completeness?.percentage) || 0,
				completion_percentage_required: completeness.percentage, // for consistency
				completion_status: completeness,
				verification: {
					email_verified: !!user?.email_verified_at,
					is_verified: p.is_verified || false,
					is_id_verified: p.is_id_verified || false,
					verification_level: p.is_id_verified ? "full" : (p.is_verified ? "basic" : "none"),
				},
    // Top-level convenience fields (frontend expects these flat)
    is_verified: p.is_verified || false,
    is_id_verified: p.is_id_verified || false,
    location_description: p.location_description || null,
    token_balance: user?.token_balance ? Number(user.token_balance) : 0,
    verification_level: p.is_id_verified ? "full" : (p.is_verified ? "basic" : "none"),
				photos: photos.map((ph: any) => ({
					id: Number(ph.id),
					url: filePathToUrl(ph.file_path),
					is_private: ph.is_private || false,
					is_primary: ph.is_primary || false,
					photo_type: ph.photo_type || "real",
				})),
			},
		});
	} catch (error: any) {
		console.error("[GET /api/profile]", error.message);
		res.json({});
	}
});

// POST /api/profile/date-of-birth — the single set-once DOB write path.
// (This router is mounted under BOTH /api/profile and /api/users, so the
// endpoint answers at /api/users/date-of-birth too; the 1c gate exempts
// both spellings.)
//
// Rulings 1c + 2c (Robert, Dec 18, 2026): a DOB-less account submits its
// date of birth here — validated (parseable + 18+, same rules as
// registration) and written to both date columns. Once a DOB exists it
// can never be changed through the API: a different date gets 409 with a
// pointer to support; the same date is an idempotent no-op success.
router.post("/date-of-birth", authenticate, async (req: any, res) => {
	try {
		const userId = BigInt(req.user.id);
		const rawDob = req.body?.date_of_birth ?? req.body?.birthdate;
		if (rawDob === undefined || rawDob === null || rawDob === "") {
			return res.status(400).json({ message: DOB_INVALID_MESSAGE });
		}
		const existing = await prisma.user_profiles.findFirst({
			where: { user_id: userId },
		});
		const check = enforceDobImmutability(existing, {
			date_of_birth: rawDob,
		});
		if (!check.ok) {
			return res.status(check.status).json({ message: check.message });
		}
		if (check.strip) {
			// Already on file with this exact date — nothing to write.
			const stored = normalizeDob(
				(existing as any)?.date_of_birth ?? (existing as any)?.birthdate,
			);
			return res.json({
				success: true,
				date_of_birth: stored ? dobToDateString(stored) : null,
			});
		}
		const dob = normalizeDob(rawDob) as Date;
		if (existing) {
			await prisma.user_profiles.update({
				where: { id: existing.id },
				data: { date_of_birth: dob, birthdate: dob },
			});
		} else {
			await prisma.user_profiles.create({
				data: { user_id: userId, date_of_birth: dob, birthdate: dob },
			});
		}
		return res.json({ success: true, date_of_birth: dobToDateString(dob) });
	} catch (error: any) {
		console.error("[POST /api/profile/date-of-birth]", error.message);
		return res
			.status(500)
			.json({ message: error.message || "Failed to save date of birth" });
	}
});

// POST /api/profile - Create/update profile
router.post("/", authenticate, async (req: any, res) => {
	// Reuse PUT logic — same sanitization, column filtering, type coercion
	try {
		const userId = BigInt(req.user.id);
		const raw = req.body || {};

		let updatedEmail: string | undefined;
		if (typeof raw.email === "string" && raw.email.trim().length > 0) {
			const normalizedEmail = raw.email.trim().toLowerCase();
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
				return res.status(422).json({ message: "Please provide a valid email address" });
			}
			const emailTaken = await prisma.users.findFirst({
				where: { email: normalizedEmail, id: { not: userId } },
				select: { id: true },
			});
			if (emailTaken) {
				return res.status(422).json({ message: "Email is already in use by another account" });
			}
			await prisma.users.update({
				where: { id: userId },
				data: { email: normalizedEmail, updated_at: new Date() },
			});
			updatedEmail = normalizedEmail;
		}

		const data: any = {};
		for (const [key, val] of Object.entries(raw)) {
			if (val === undefined || val === null) continue;
			if (key === "location") {
				const loc = val as any;
				if (loc.latitude != null) data.location_latitude = Number(loc.latitude);
				if (loc.longitude != null)
					data.location_longitude = Number(loc.longitude);
				if (loc.city || loc.state)
					data.location_description = [loc.city, loc.state]
						.filter(Boolean)
						.join(", ");
				if (loc.max_distance != null)
					data.location_name = String(loc.max_distance);
				// Store match_scope, search_country, search_city in preferences
				if (loc.match_scope || loc.search_country || loc.search_city) {
					const existingPrefs =
						typeof raw.preferences === "object" ? raw.preferences : {};
					const mergedPrefs = { ...existingPrefs };
					if (loc.match_scope) mergedPrefs.match_scope = loc.match_scope;
					if (loc.search_country)
						mergedPrefs.search_country = loc.search_country;
					if (loc.search_city) mergedPrefs.search_city = loc.search_city;
				}
				continue;
			}
			if (key === "travel_location") {
				const loc = val as any;
				if (loc.latitude != null) data.travel_latitude = Number(loc.latitude);
				if (loc.longitude != null)
					data.travel_longitude = Number(loc.longitude);
				if (loc.name != null) data.travel_location_name = loc.name;
				continue;
			}
			if (key === "voice_intro" || key === "voice_intro_url") continue;
			if (key === "looking_for") {
				data[key] = typeof val === "string" ? val : JSON.stringify(val);
				continue;
			}
			if (!PROFILE_COLUMNS.has(key)) continue;
			if (JSON_COLUMNS.has(key)) {
				data[key] = typeof val === "string" ? val : JSON.stringify(val);
			} else {
				data[key] = val;
			}
		}

		// Sync both date columns so reads always work
		if (data.birthdate && !data.date_of_birth)
			data.date_of_birth = data.birthdate;
		if (data.date_of_birth && !data.birthdate)
			data.birthdate = data.date_of_birth;
		if (
			data.birthdate &&
			typeof data.birthdate === "string" &&
			data.birthdate.length === 10
		)
			data.birthdate = new Date(data.birthdate + "T00:00:00.000Z");
		if (
			data.date_of_birth &&
			typeof data.date_of_birth === "string" &&
			data.date_of_birth.length === 10
		)
			data.date_of_birth = new Date(data.date_of_birth + "T00:00:00.000Z");

		delete data.id;
		delete data.user_id;
		delete data.created_at;
		delete data.updated_at;

		const STRING_BOOL_COLUMNS = ["tattoos", "piercings"];
		for (const col of STRING_BOOL_COLUMNS) {
			if (col in data && typeof data[col] === "boolean")
				data[col] = data[col] ? "true" : "false";
		}
		const BOOL_COLUMNS = ["has_children", "wants_children", "has_pets"];
		for (const col of BOOL_COLUMNS) {
			if (col in data && typeof data[col] === "string")
				data[col] = data[col] === "true" || data[col] === "1";
		}

		if (raw.is_confessional_mode !== undefined) {
			const basePrefs = data.preferences
				? (typeof data.preferences === "string" ? JSON.parse(data.preferences) : data.preferences)
				: {};
			data.preferences = JSON.stringify({
				...basePrefs,
				is_confessional_mode: Boolean(raw.is_confessional_mode),
			});
		}

		const existing = await prisma.user_profiles.findFirst({
			where: { user_id: userId },
		});
		// Ruling 2c (Robert, Dec 18, 2026): DOB is immutable once set.
		const dobCheck = enforceDobImmutability(existing, data);
		if (!dobCheck.ok) {
			return res.status(dobCheck.status).json({ message: dobCheck.message });
		}
		if (dobCheck.strip) {
			delete data.date_of_birth;
			delete data.birthdate;
		} else if (data.date_of_birth !== undefined || data.birthdate !== undefined) {
			// First-time set: persist the normalized date under both columns.
			const dob = normalizeDob(data.date_of_birth ?? data.birthdate);
			if (dob) {
				data.date_of_birth = dob;
				data.birthdate = dob;
			}
		}
		if (Object.keys(data).length === 0 && updatedEmail) {
			return res.json({ ...(existing ? serialize(existing) : {}), email: updatedEmail, success: true });
		}
		if (existing) {
			const updated = await prisma.user_profiles.update({
				where: { id: existing.id },
				data,
			});

            if (updated.is_federated) {
                const user = await prisma.users.findUnique({ where: { id: userId } });
                federationService.broadcastProfileUpdate(userId, {
                    ...updated,
                    preferredUsername: user?.name
                }).catch(() => {});
            }

			res.json(serialize(updated));
		} else {
			const created = await prisma.user_profiles.create({
				data: { user_id: userId, ...data },
			});
			res.json(serialize(created));
		}
	} catch (error: any) {
		console.error("[POST /api/profile]", error.message);
		res
			.status(500)
			.json({ message: error.message || "Failed to update profile" });
	}
});

// Helper: recursively convert BigInt to Number for JSON serialization
function serialize(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "bigint") return Number(obj);
  if (typeof obj === "number" && isNaN(obj)) return null;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map((v: any) => serialize(v));
  if (typeof obj === "object") {
    // Detect Prisma Decimal by {s, e, d} signature
    if (obj.s !== undefined && obj.e !== undefined && Array.isArray(obj.d)) {
      try {
        // First digit group is unpadded, subsequent are zero-padded to 7 digits
        const parts: string[] = [];
        for (let i = 0; i < obj.d.length; i++) {
          const d = String(obj.d[i]);
          parts.push(i === 0 ? d : d.padStart(7, '0'));
        }
        const digitStr = parts.join('');
        const intDigits = obj.e + 1;
        const sign = obj.s === -1 ? '-' : '';
        if (digitStr.length <= intDigits) {
          return parseFloat(sign + digitStr + '0'.repeat(intDigits - digitStr.length));
        }
        return parseFloat(sign + digitStr.slice(0, intDigits) + '.' + digitStr.slice(intDigits));
      } catch { return 0; }
    }
    const out: any = {};
    for (const key of Object.keys(obj)) {
      out[key] = serialize(obj[key]);
    }
    return out;
  }
  return obj;
}

// Helper: safely parse JSON fields that may already be objects or strings
function parseJsonField(val: any): any {
	if (!val) return val;
	if (typeof val === "object") return val;
	if (typeof val === "string") {
		try {
			return JSON.parse(val);
		} catch {
			return val;
		}
	}
	return val;
}

function getEmptyCompletenessSummary() {
	return {
		percentage: 0,
		required_complete: false,
		missing_required: ["profile"],
		missing_optional: [],
		sections: {
			basic: false,
			location: false,
			preferences: false,
			interests: false,
			physical: false,
			lifestyle: false,
		},
	};
}

async function calculateProfileCompletenessSummary(userId: bigint, profile: any) {
	if (!profile) {
		return getEmptyCompletenessSummary();
	}

	const photoCount = await prisma.photos.count({
		where: { user_id: userId, is_private: false },
	});
	const interestsArr = Array.isArray(parseJsonField(profile.interests))
		? parseJsonField(profile.interests)
		: [];
	const lookingForArr = Array.isArray(parseJsonField(profile.looking_for))
		? parseJsonField(profile.looking_for)
		: [];
	const prefsRaw: any = parseJsonField(profile.preferences) || {};
	const prefs = typeof prefsRaw === "object" && !Array.isArray(prefsRaw) ? prefsRaw : {};
	const birthDate = profile.date_of_birth || profile.birthdate;

	let earned = 0;
	const missing_required: string[] = [];
	const missing_optional: string[] = [];

	if (photoCount >= 3) earned += 25;
	else missing_required.push("photos");

	if (profile.bio && String(profile.bio).trim().length >= 10) earned += 20;
	else missing_required.push("bio");

	if (birthDate) earned += 10;
	else missing_required.push("age");

	if (profile.location_description || profile.location_latitude) earned += 10;
	else missing_required.push("location");

	if (interestsArr.length >= 3) earned += 10;
	else missing_optional.push("interests");

	if (profile.occupation || (prefs && prefs.occupation)) earned += 5;
	else missing_optional.push("occupation");

	if (profile.education || (prefs && prefs.education)) earned += 5;
	else missing_optional.push("education");

	if (profile.height_cm) earned += 3;
	else missing_optional.push("height");

	if (profile.religion) earned += 3;
	else missing_optional.push("religion");

	if (profile.political_views) earned += 3;
	else missing_optional.push("politics");

	if (profile.drinking_status || (prefs && prefs.drinking)) earned += 3;
	else missing_optional.push("drinking");

	if (profile.smoking_status || (prefs && prefs.smoking)) earned += 3;
	else missing_optional.push("smoking");

	return {
		percentage: earned,
		required_complete: missing_required.length === 0,
		missing_required,
		missing_optional,
		sections: {
			basic: !!(profile.display_name && profile.bio && birthDate && profile.gender),
			location: !!(profile.location_description || profile.location_latitude),
			preferences: !!(
				lookingForArr.length > 0 ||
				prefs.age_range_min ||
				prefs.age_range_max ||
				prefs.height_min ||
				prefs.height_max
			),
			interests: interestsArr.length > 0,
			physical: !!(profile.height_cm || profile.body_type),
			lifestyle: !!(
				profile.drinking_status ||
				prefs.drinking ||
				profile.smoking_status ||
				prefs.smoking ||
				profile.cannabis_status ||
				prefs.cannabis ||
				profile.occupation
			),
		},
	};
}

// Known columns that exist in user_profiles table
const PROFILE_COLUMNS = new Set([
	"id",
	"user_id",
	"display_name",
	"date_of_birth",
	"gender",
	"pronouns",
	"sexual_orientation",
	"relationship_style",
	"looking_for",
	"bio",
	"voice_intro_url",
	"birthdate",
	"location_latitude",
	"location_longitude",
	"location_description",
	"sti_status",
	"preferences",
	"love_language",
	"personality_type",
	"political_views",
	"religion",
	"sleep_schedule",
	"social_media",
	"avatar_url",
	"is_federated",
	"journal_circle_group_id",
	"created_at",
	"updated_at",
	"is_verified",
	"is_id_verified",
	"zk_id_issuer",
	"id_verified_at",
	"verified_at",
	"verification_photo_path",
	"smoking_status",
	"drinking_status",
	"cannabis_status",
	"dietary_preferences",
	"zodiac_sign",
	"relationship_goals",
	"has_children",
	"wants_children",
	"has_pets",
	"languages",
	"interests",
	"height_cm",
	"body_type",
	"hair_color",
	"eye_color",
	"skin_tone",
	"facial_hair",
	"dominant_hand",
	"fitness_level",
	"clothing_style",
	"ethnicity",
	"occupation",
	"education",
	"relationship_status",
	"interested_in",
	"penis_length_cm",
	"penis_girth_cm",
	"fetishes",
	"breast_size",
	"tattoos",
	"piercings",
	"avatar_prompt",
	"avatar_status",
	"preferred_language",
	"is_travel_mode",
	"is_incognito",
	"subscription_price",
	"travel_latitude",
	"travel_longitude",
	"travel_location_name",
	"latitude",
	"longitude",
	"location_name",
	"current_emotion",
	"emotion_updated_at",
]);

// JSON columns that should be stringified before saving
const JSON_COLUMNS = new Set([
	"preferences",
	"looking_for",
	"interests",
	"languages",
	"social_media",
	"sti_status",
	"fetishes",
	"interested_in",
]);

// PUT /api/profile - Update profile
router.put("/", authenticate, async (req: any, res) => {
	try {
		const userId = BigInt(req.user.id);
		const raw = req.body || {};

		// Support account-level email updates sent via PUT /api/profile (AccountSettingsPage)
		let updatedEmail: string | undefined;
		if (typeof raw.email === "string" && raw.email.trim().length > 0) {
			const normalizedEmail = raw.email.trim().toLowerCase();
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
				return res.status(422).json({ message: "Please provide a valid email address" });
			}
			const emailTaken = await prisma.users.findFirst({
				where: { email: normalizedEmail, id: { not: userId } },
				select: { id: true },
			});
			if (emailTaken) {
				return res.status(422).json({ message: "Email is already in use by another account" });
			}
			await prisma.users.update({
				where: { id: userId },
				data: { email: normalizedEmail, updated_at: new Date() },
			});
			updatedEmail = normalizedEmail;
		}

		// Map nested objects to flat DB columns
		const data: any = {};
		for (const [key, val] of Object.entries(raw)) {
			if (val === undefined || val === null) continue;
			if (key === "location") {
				const loc = val as any;
				if (loc.latitude != null) data.location_latitude = Number(loc.latitude);
				if (loc.longitude != null)
					data.location_longitude = Number(loc.longitude);
				if (loc.city || loc.state)
					data.location_description = [loc.city, loc.state]
						.filter(Boolean)
						.join(", ");
				if (loc.max_distance != null)
					data.location_name = String(loc.max_distance);
				// Store match_scope, search_country, search_city in preferences
				if (loc.match_scope || loc.search_country || loc.search_city) {
					const existingPrefs =
						typeof raw.preferences === "object" ? raw.preferences : {};
					const mergedPrefs = { ...existingPrefs };
					if (loc.match_scope) mergedPrefs.match_scope = loc.match_scope;
					if (loc.search_country)
						mergedPrefs.search_country = loc.search_country;
					if (loc.search_city) mergedPrefs.search_city = loc.search_city;
				}
				continue; // Don't pass nested 'location' to Prisma
			}
			if (key === "travel_location") {
				const loc = val as any;
				if (loc.latitude != null) data.travel_latitude = Number(loc.latitude);
				if (loc.longitude != null)
					data.travel_longitude = Number(loc.longitude);
				if (loc.name != null) data.travel_location_name = loc.name;
				continue;
			}
			if (key === "voice_intro") continue; // Handled via multipart upload
			if (!PROFILE_COLUMNS.has(key)) continue; // Skip unknown fields
			if (JSON_COLUMNS.has(key)) {
				data[key] = typeof val === "string" ? val : JSON.stringify(val);
			} else {
				data[key] = val;
			}
		}

		// Convert date-only strings to full ISO DateTime for Prisma
		// Sync both date columns so reads always work
		if (data.birthdate && !data.date_of_birth)
			data.date_of_birth = data.birthdate;
		if (data.date_of_birth && !data.birthdate)
			data.birthdate = data.date_of_birth;

		if (
			data.birthdate &&
			typeof data.birthdate === "string" &&
			data.birthdate.length === 10
		) {
			data.birthdate = new Date(data.birthdate + "T00:00:00.000Z");
		}
		if (
			data.date_of_birth &&
			typeof data.date_of_birth === "string" &&
			data.date_of_birth.length === 10
		) {
			data.date_of_birth = new Date(data.date_of_birth + "T00:00:00.000Z");
		}

		// Sync lifestyle preference fields to top-level DB columns
		try {
			const prefs =
				typeof raw.preferences === "string"
					? JSON.parse(raw.preferences)
					: raw.preferences || {};
			if (prefs.drinking && !data.drinking_status)
				data.drinking_status = prefs.drinking;
			if (prefs.smoking && !data.smoking_status)
				data.smoking_status = prefs.smoking;
			if (prefs.cannabis && !data.cannabis_status)
				data.cannabis_status = prefs.cannabis;
			if (prefs.occupation && !data.occupation)
				data.occupation = prefs.occupation;
			if (prefs.education && !data.education) data.education = prefs.education;
		} catch {
			// Preference hints (smoking/cannabis/occupation/education) are advisory
			// enrichment only. A malformed or unexpected value must not fail the whole
			// profile write, so the hint is skipped and the field keeps its prior value.
		}

		// Remove fields that should not be set directly
		delete data.id;
		delete data.user_id;
		delete data.created_at;
		delete data.updated_at;

		// Coerce boolean values to strings for string-typed columns
		// (user_profiles has tattoos/piercings as String?, but frontend sends Boolean)
		const STRING_BOOL_COLUMNS = ["tattoos", "piercings"];
		for (const col of STRING_BOOL_COLUMNS) {
			if (col in data && typeof data[col] === "boolean") {
				data[col] = data[col] ? "true" : "false";
			}
		}
		// Coerce boolean values for actual Boolean columns (ensure proper type)
		const BOOL_COLUMNS = ["has_children", "wants_children", "has_pets"];
		for (const col of BOOL_COLUMNS) {
			if (col in data && typeof data[col] === "string") {
				data[col] = data[col] === "true" || data[col] === "1";
			}
		}

		if (raw.is_confessional_mode !== undefined) {
			const basePrefs = data.preferences
				? (typeof data.preferences === "string" ? JSON.parse(data.preferences) : data.preferences)
				: {};
			data.preferences = JSON.stringify({
				...basePrefs,
				is_confessional_mode: Boolean(raw.is_confessional_mode),
			});
		}

		const existing = await prisma.user_profiles.findFirst({
			where: { user_id: userId },
		});
		// Ruling 2c (Robert, Dec 18, 2026): DOB is immutable once set.
		const dobCheck = enforceDobImmutability(existing, data);
		if (!dobCheck.ok) {
			return res.status(dobCheck.status).json({ message: dobCheck.message });
		}
		if (dobCheck.strip) {
			delete data.date_of_birth;
			delete data.birthdate;
		} else if (data.date_of_birth !== undefined || data.birthdate !== undefined) {
			// First-time set: persist the normalized date under both columns.
			const dob = normalizeDob(data.date_of_birth ?? data.birthdate);
			if (dob) {
				data.date_of_birth = dob;
				data.birthdate = dob;
			}
		}
		if (Object.keys(data).length === 0 && updatedEmail) {
			return res.json({ ...(existing ? serialize(existing) : {}), email: updatedEmail, success: true });
		}
		// Merge preferences instead of overwriting
		if (existing && data.preferences) {
			try {
				const existingPrefs =
					typeof existing.preferences === "string"
						? JSON.parse(existing.preferences)
						: existing.preferences || {};
				const incomingPrefs =
					typeof data.preferences === "string"
						? JSON.parse(data.preferences)
						: data.preferences;
				data.preferences = JSON.stringify({
					...existingPrefs,
					...incomingPrefs,
				});
			} catch {
				// Best-effort merge of the `preferences` JSON blob. A malformed existing
				// blob must not fail the write; the user's other updates still land.
			}
		}
		if (existing) {
			const updated = await prisma.user_profiles.update({
				where: { id: existing.id },
				data,
			});

            if (updated.is_federated) {
                const user = await prisma.users.findUnique({ where: { id: userId } });
                federationService.broadcastProfileUpdate(userId, {
                    ...updated,
                    preferredUsername: user?.name
                }).catch(() => {});
            }

			res.json(serialize(updated));
		} else {
			const created = await prisma.user_profiles.create({
				data: { user_id: userId, ...data },
			});
			res.json(serialize(created));
		}
	} catch (error: any) {
		console.error("[PUT /api/profile]", error.message);
		res
			.status(500)
			.json({ message: error.message || "Failed to update profile" });
	}
});

// PUT /api/profile/password - Change current user's password
router.put("/password", authenticate, async (req: any, res) => {
	try {
		const userId = BigInt(req.user.id);
		const { current_password, password, password_confirmation } = req.body || {};

		if (!current_password || !password) {
			return res.status(422).json({ message: "Current password and new password are required" });
		}
		if (String(password).length < 8) {
			return res.status(422).json({ message: "New password must be at least 8 characters" });
		}
		if (password_confirmation !== undefined && password !== password_confirmation) {
			return res.status(422).json({ message: "New passwords do not match" });
		}

		const user = await prisma.users.findUnique({ where: { id: userId } });
		if (!user || !user.password) {
			return res.status(404).json({ message: "User account not found" });
		}

		const isValid = await bcrypt.compare(String(current_password), user.password);
		if (!isValid) {
			return res.status(422).json({ message: "Current password is incorrect" });
		}

		const hashedPassword = await bcrypt.hash(String(password), 10);
		await prisma.users.update({
			where: { id: userId },
			data: { password: hashedPassword, updated_at: new Date() },
		});

		res.json({ success: true, message: "Password updated successfully" });
	} catch (error: any) {
		console.error("[PUT /api/profile/password]", error.message);
		res.status(500).json({ message: "Failed to update password" });
	}
});

// POST /api/profile/delete - Delete current user's account (GDPR)
// Using POST instead of DELETE to reliably send password in body
//
// COMPLETENESS CONTRACT (2026-12-24): a completed deletion leaves NOTHING
// live behind — no owned group, no balance, no active location, no valid
// token, no orphaned upload file. The previous flow failed this for any
// member who had created a group: groups.created_by_user_id is the
// schema's only onDelete:NoAction FK to users, nothing disposed of owned
// groups, and users.delete() threw AFTER anonymization had committed —
// the account survived as an anonymized zombie still owning the group,
// its wallet, its location, and a working pre-delete JWT (QA user 334,
// mining/validation-cleanup-2026-12-24). The steps below are ordered so
// that failure at any point leaves a scrubbed, asset-less shell rather
// than a live one.
router.post("/delete", authenticate, async (req: any, res) => {
	try {
		const userId = BigInt(req.user.id);
		const { password } = req.body || {};

		// Require password verification for security
		if (!password) {
			return res.status(422).json({ message: "Password is required to delete your account" });
		}

		const user = await prisma.users.findUnique({ where: { id: userId } });
		if (!user) {
			return res.status(404).json({ message: "User not found" });
		}

		// bcrypt imported at top
		const isValid = await bcrypt.compare(password, user.password);
		if (!isValid) {
			return res.status(422).json({ message: "Incorrect password" });
		}

		// Capture the photo rows BEFORE their rows are deleted so the files
		// can be removed from disk once the DB side has committed.
		let photoRows: Array<{
			file_path: string;
			original_path: string | null;
			thumbnail_path: string | null;
		}> = [];
		try {
			const rows = await prisma.photos.findMany({
				where: { user_id: userId },
				select: { file_path: true, original_path: true, thumbnail_path: true },
			});
			if (Array.isArray(rows)) photoRows = rows;
		} catch { /* photos table may not exist yet; nothing to unlink */ }

		// Anonymize user data before deletion (GDPR compliance) — and strip
		// everything live in the same write, so a failure further down can
		// never leave a working account behind:
		// - token_valid_after = now revokes every JWT issued so far, using
		//   the same mechanism logout uses (routes/auth.ts); the zombie
		//   specimen's pre-delete token kept authenticating because the old
		//   flow never bumped it.
		// - token_balance zeroed and referral_code cleared: the shell must
		//   not hold spendable balance or a live referral identity.
		await prisma.users.update({
			where: { id: userId },
			data: {
				name: "Deleted User",
				email: "deleted_" + userId + "@fwber.online",
				password: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10),
				token_valid_after: new Date(),
				token_balance: 0,
				referral_code: null,
			},
		});

		// REQUIRED (not part of the graceful-skip loop below): dispose of
		// groups this user created BEFORE users.delete(). Owned groups are
		// deleted with their creator — the same disposition this flow gives
		// the user's other owned content (photos, sent messages, profile);
		// members, posts, messages and matches inside them cascade from
		// the group rows. If this step fails, deletion aborts with a clean
		// error instead of half-completing into a zombie.
		await prisma.groups.deleteMany({ where: { created_by_user_id: userId } });

		// Delete related records in order (respecting foreign keys)
		// Using individual try/catch to handle missing tables gracefully.
		// Beyond the original set, this sweep covers every user-keyed table
		// the old flow left behind — including the ones with NO FK relation
		// to users (verification_tokens, password_reset_tokens, sessions,
		// trust_scores), which survive even a successful users.delete()
		// unless removed explicitly (QA user 335 kept a verification token).
		const cleanupOps = [
			() => prisma.photos.deleteMany({ where: { user_id: userId } }),
			() => prisma.user_profiles.deleteMany({ where: { user_id: userId } }),
			() => prisma.matches.deleteMany({ where: { user1_id: userId } }),
			() => prisma.matches.deleteMany({ where: { user2_id: userId } }),
			() => prisma.messages.deleteMany({ where: { sender_id: userId } }),
			() => prisma.blocks.deleteMany({ where: { blocker_id: userId } }),
			() => prisma.blocks.deleteMany({ where: { blocked_id: userId } }),
			() => prisma.reports.deleteMany({ where: { reporter_id: userId } }),
			() => prisma.api_tokens.deleteMany({ where: { user_id: userId } }),
			// Own group participation elsewhere (owned groups already gone).
			() => prisma.group_members.deleteMany({ where: { user_id: userId } }),
			() => prisma.group_posts.deleteMany({ where: { user_id: userId } }),
			// Wallet ledgers: a deleted account holds no balance history.
			() => prisma.wallet_transactions.deleteMany({ where: { user_id: userId } }),
			() => prisma.token_transactions.deleteMany({ where: { user_id: userId } }),
			() => prisma.user_gifts.deleteMany({ where: { sender_id: userId } }),
			() => prisma.user_gifts.deleteMany({ where: { receiver_id: userId } }),
			// Presence, preferences and profile-adjacent state.
			() => prisma.user_locations.deleteMany({ where: { user_id: userId } }),
			() => prisma.notifications.deleteMany({ where: { user_id: userId } }),
			() => prisma.notification_preferences.deleteMany({ where: { user_id: userId } }),
			() => prisma.user_achievements.deleteMany({ where: { user_id: userId } }),
			() => prisma.user_public_keys.deleteMany({ where: { user_id: userId } }),
			() => prisma.profile_views.deleteMany({ where: { viewed_user_id: userId } }),
			() => prisma.profile_views.deleteMany({ where: { viewer_user_id: userId } }),
			// Avatar pipeline records (consent records go with the account).
			() => prisma.avatar_generation_jobs.deleteMany({ where: { user_id: userId } }),
			() => prisma.avatar_consent_records.deleteMany({ where: { user_id: userId } }),
			// Tables with no FK to users — explicit removal or they persist.
			() => prisma.trust_scores.deleteMany({ where: { user_id: userId } }),
			() => prisma.verification_tokens.deleteMany({ where: { user_id: userId } }),
			() => prisma.password_reset_tokens.deleteMany({ where: { user_id: userId } }),
			() => prisma.sessions.deleteMany({ where: { user_id: userId } }),
		];

		for (const op of cleanupOps) {
			try { await op(); } catch { /* optional table may not exist yet; skip */ }
		}

		// security_events are the audit trail: the rows are KEPT (a deletion
		// must not erase the security record) but the identity link is
		// severed — user_id is nullable precisely so it can be nulled here.
		try {
			await prisma.security_events.updateMany({
				where: { user_id: userId },
				data: { user_id: null },
			});
		} catch { /* table may not exist yet; skip */ }

		// Delete the user account itself
		await prisma.users.delete({ where: { id: userId } });

		// Remove the uploaded files last, best-effort: the rows are gone,
		// and a failed unlink must not turn a completed deletion into an
		// error. (An orphaned file keeps serving publicly — QA photo 343.)
		await deletePhotoFiles(photoRows);

    checkAndUnlockAchievements(userId).catch(() => {});
res.json({ message: "Account deleted successfully" });
	} catch (error: any) {
		console.error("[DELETE /api/profile]", error);
		// Never surface raw ORM/driver errors to the client — the old
		// handler returned the Prisma FK message verbatim.
		res
			.status(500)
			.json({ message: "Failed to delete account" });
	}
});

// GET /api/profile/completeness
router.get("/completeness", authenticate, async (req: any, res) => {
	try {
		const userId = BigInt(req.user.id);
		const profile = await prisma.user_profiles.findFirst({
			where: { user_id: userId },
		});

		if (!profile) {
			return res.json(getEmptyCompletenessSummary());
		}

		res.json(await calculateProfileCompletenessSummary(userId, profile));
	} catch {
		res.json(getEmptyCompletenessSummary());
	}
});

// GET /api/users/search - Search users
router.get("/search", authenticate, async (req: any, res) => {
	try {
		const { q } = req.query;
		if (!q) return res.json([]);

		const users = await prisma.users.findMany({
			where: {
				OR: [
					{ name: { contains: String(q) } },
					{ email: { contains: String(q) } },
				],
			},
			take: 20,
			select: {
				id: true,
				name: true,
				email: true,
				user_profiles: {
					select: {
						bio: true,
						location_description: true,
						display_name: true,
					},
				},
			},
		});

		res.json(
			(users as any).map((u: any) => {
				const p = Array.isArray(u.user_profiles) ? u.user_profiles[0] : (u as any).user_profiles;
				return {
					id: Number(u.id),
					email: u.email,
					profile: {
						display_name: p?.display_name || u.name,
						bio: (p as any)?.bio,
						location: {
							city: (p as any)?.location_description?.split(",")[0] || "",
						},
					},
				};
			}),
		);
	} catch {
		res.status(500).json({ message: "Search failed" });
	}
});

// POST /api/profile/:id/view - Record a profile view.
//
// NOTE: this route was previously registered TWICE (here and again ~140 lines
// below). Express serves only the FIRST registration, so the second handler —
// the one carrying 24-hour deduplication and the `reason: 'already_viewed'`
// response — was unreachable dead code. Deduplication therefore relied entirely
// on the DB unique constraint silently swallowing the insert, and clients could
// never be told `already_viewed`. The two handlers are merged here: this one now
// performs the 24-hour dedup explicitly and reports it honestly.
router.post("/:id/view", authenticate, async (req: any, res) => {
  try {
    const targetUserId = BigInt(req.params.id);
    const viewerUserId = BigInt(req.user.id);
    const viewerIp: string = ((req.headers["x-forwarded-for"] as string) || (req.socket as any)?.remoteAddress || "unknown" || "").toString().split(",")[0].trim();

    if (targetUserId === viewerUserId) {
      return res.json({ recorded: false, message: "Self-views not recorded" });
    }

    // 24-hour deduplication. Checked explicitly rather than relying on the unique
    // constraint, so the client gets an honest `already_viewed` instead of a
    // `recorded: true` for a row that was never written.
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existing = await prisma.profile_views.findFirst({
      where: {
        viewed_user_id: targetUserId,
        viewer_user_id: viewerUserId,
        created_at: { gte: dayAgo },
      },
    });

    if (existing) {
      return res.json({ recorded: false, reason: "already_viewed" });
    }

    // Record the profile view
    try {
      await prisma.profile_views.create({
        data: {
          viewed_user_id: targetUserId,
          viewer_user_id: viewerUserId,
          viewer_ip: viewerIp,
          user_agent: String(req.headers["user-agent"] || "").substring(0, 255),
        },
      });
    } catch {
      // A concurrent request won the race and the unique constraint rejected this
      // insert. Report it as the duplicate it is, not as a failure — nothing is
      // wrong, and surfacing an error here would alarm the client over a non-problem.
      return res.json({ recorded: false, reason: "already_viewed" });
    }

    res.json({ recorded: true });
  } catch (error: any) {
    console.error("[POST /api/profile/:id/view]", error.message);
    res.json({ recorded: false });
  }
});

// GET /api/profile/views - Current user's profile view history (shortcut)
router.get("/views", authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const views = await prisma.profile_views.findMany({
      where: { viewed_user_id: userId },
      orderBy: { created_at: "desc" },
      take: 50,
      include: {
        users_profile_views_viewer_user_idTousers: {
          select: { name: true, user_profiles: { select: { display_name: true, avatar_url: true }, take: 1 } },
        },
      },
    });
    const serializedViews = views.map((v: any) => {
      const viewer = v.users_profile_views_viewer_user_idTousers;
      const profile = Array.isArray(viewer?.user_profiles) ? viewer.user_profiles[0] : viewer?.user_profiles;
      return {
        id: Number(v.id),
        viewer_user_id: Number(v.viewer_user_id),
        viewed_user_id: Number(v.viewed_user_id),
        viewer_name: profile?.display_name || viewer?.name || "Anonymous",
        viewer_avatar_url: profile?.avatar_url || null,
        viewed_at: v.created_at ? new Date(v.created_at).toISOString() : null,
        viewer_ip: v.viewer_ip || null,
      };
    });
    res.json({ views: serializedViews, total: serializedViews.length });
  } catch (error: any) {
    console.error("[GET /api/profile/views]", error.message);
    res.json({ views: [], total: 0 });
  }
});

// GET /api/profile/:id/views - Profile view history
router.get("/:id/views", authenticate, async (req: any, res) => {
	try {
		const targetUserId = BigInt(req.params.id);
		const requestingUserId = BigInt(req.user.id);

		// Users can only see their own profile views
		if (targetUserId !== requestingUserId) {
			return res.status(403).json({ message: 'You can only view your own profile views' });
		}

		const views = await prisma.profile_views.findMany({
			where: { viewed_user_id: targetUserId },
			take: 50,
			orderBy: { created_at: 'desc' },
			include: {
				users_profile_views_viewer_user_idTousers: {
					select: { id: true, name: true, user_profiles: { select: { display_name: true, avatar_url: true } } },
				},
			},
		});

		const serializedViews = views.map((v: any) => {
			const viewer = v.users_profile_views_viewer_user_idTousers;
			const profile = Array.isArray(viewer?.user_profiles) ? viewer.user_profiles[0] : viewer?.user_profiles;
			return {
				id: Number(v.id),
				viewer_name: profile?.display_name || viewer?.name || 'Anonymous',
				viewer_avatar: profile?.avatar_url || null,
				viewed_at: v.created_at,
			};
		});

		res.json({ views: serializedViews, total: views.length });
	} catch {
		res.json({ views: [], total: 0 });
	}
});

// GET /api/profile/:id/view-stats - Profile view statistics
router.get("/:id/view-stats", authenticate, async (req: any, res) => {
	try {
		const targetUserId = BigInt(req.params.id);
		const requestingUserId = BigInt(req.user.id);

		if (targetUserId !== requestingUserId) {
			return res.status(403).json({ message: 'You can only view your own stats' });
		}

		const totalViews = await prisma.profile_views.count({
			where: { viewed_user_id: targetUserId },
		});

		const today = new Date();
		today.setHours(0, 0, 0, 0);
		const viewsToday = await prisma.profile_views.count({
			where: { viewed_user_id: targetUserId, created_at: { gte: today } },
		});

		const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
		const viewsThisWeek = await prisma.profile_views.count({
			where: { viewed_user_id: targetUserId, created_at: { gte: weekAgo } },
		});

		const uniqueViewers = await prisma.profile_views.groupBy({
			by: ['viewer_user_id'],
			where: { viewed_user_id: targetUserId, viewer_user_id: { not: null } },
		});

		res.json({ total_views: totalViews, unique_viewers: uniqueViewers.length, today: viewsToday, this_week: viewsThisWeek });
	} catch {
		res.json({ total_views: 0, unique_viewers: 0, today: 0, this_week: 0 });
	}
});

// (The duplicate `POST /:id/view` registration that lived here has been removed.
//  Express serves only the FIRST registration of a route, so this copy was
//  unreachable dead code. Its 24-hour deduplication and `reason: 'already_viewed'`
//  response have been merged into the live handler near the top of this section.)



// GET /api/users/:id/wallet - Return user's public Solana wallet address for P2P SPL transfers
router.get("/:id/wallet", authenticate, async (req: any, res) => {
	try {
		const targetUserId = req.params.id === "me"
			? BigInt(req.user.id)
			: (() => { try { return BigInt(req.params.id); } catch { return null; } })();
		if (!targetUserId) {
			return res.status(400).json({ message: "Invalid user ID" });
		}
		const user = await prisma.users.findUnique({
			where: { id: targetUserId },
			select: { id: true, wallet_address: true },
		});
		if (!user) {
			return res.status(404).json({ message: "User not found" });
		}
		res.json({
			user_id: Number(user.id),
			wallet_address: user.wallet_address || null,
		});
	} catch (error: any) {
		console.error("[GET /api/users/:id/wallet]", error.message);
		res.status(500).json({ message: "Failed to load recipient wallet" });
	}
});

// GET /api/users/:id - Get public profile
router.get("/:id", authenticate, async (req: any, res) => {
	try {
		const targetUserId = req.params.id === "me"
      ? BigInt(req.user.id)
      : (() => { try { return BigInt(req.params.id); } catch { return null as any; } })();
		const user = await prisma.users.findUnique({
			where: { id: targetUserId },
			include: { user_profiles: true },
		});

		if (!user) return res.status(404).json({ message: "User not found" });

		const profile = Array.isArray(user.user_profiles) ? user.user_profiles[0] : user.user_profiles;
		const photos = await prisma.photos.findMany({
			where: { user_id: targetUserId, is_private: false },
			orderBy: { is_primary: "desc" },
		});

		// Basic response similar to /api/profile but for public use
		const p = profile ? serialize(profile) : {};
		if (profile) {
			for (const col of [
				"preferences",
				"looking_for",
				"interests",
				"languages",
				"social_media",
				"sti_status",
				"fetishes",
			]) {
				p[col] = parseJsonField(p[col]);
			}
		}

		// Fetch relationship links
		let relationshipLinks: any[] = [];
  try {
    relationshipLinks = await prisma.relationship_links.findMany({
			where: { user_id: targetUserId, is_confirmed: true, visibility: 'public' },
			include: {
				users_relationship_links_related_user_idTousers: {
					select: {
						id: true,
						name: true,
						user_profiles: {
							select: {
								display_name: true,
								avatar_url: true,
							},
						},
					},
				},
			},
		});
  } catch (e: any) {
    console.warn('[Profile] relationship_links query skipped:', e.message);
  }

// Calculate completeness for all profiles
		let completenessData: any = { percentage: 0, required_complete: false, missing_required: [], missing_optional: [], sections: {} };
		if (profile) {
		  try {
		    completenessData = await calculateProfileCompletenessSummary(targetUserId, profile);
		  } catch (e: any) {
		    console.warn('[Profile /:id] Completeness error:', e.message);
		  }
		}

				res.json({
			id: Number(targetUserId),
			email_verified: !!user.email_verified_at,
			created_at: user.created_at?.toISOString() || "",
			last_online: user.last_seen_at?.toISOString() || "",
			profile: {
				display_name: p.display_name || user.name || "User",
				avatar_url: p.avatar_url || (photos.find((ph: any) => ph.is_primary) ? filePathToUrl(photos.find((ph: any) => ph.is_primary)!.file_path) : null),
				bio: p.bio || "No bio yet.",
				age:
					p.date_of_birth || p.birthdate
						? Math.floor(
								(Date.now() -
									new Date(p.date_of_birth || p.birthdate).getTime()) /
									(365.25 * 24 * 60 * 60 * 1000),
							)
						: null,
				gender: p.gender,
				location: {
					city: p.location_description?.split(",")[0] || "",
					state: p.location_description?.split(",")[1]?.trim() || "",
				},
				looking_for: p.looking_for || [],
				interests: p.interests || [],
				occupation: p.occupation || null,
				education: p.education || null,
				height_cm: p.height_cm ? Number(p.height_cm) : null,
				zodiac_sign: p.zodiac_sign || null,
				drinking_status: p.drinking_status || null,
				smoking_status: p.smoking_status || null,
				religion: p.religion || null,
				political_views: p.political_views || null,
				relationship_status: p.relationship_status || null,
				body_type: p.body_type || null,
				fitness_level: p.fitness_level || null,
				languages: p.languages || [],
				is_verified: p.is_verified || false,
				is_id_verified: p.is_id_verified || false,
      location_description: p.location_description || null,
      token_balance: user?.token_balance ? Number(user.token_balance) : 0,
      verification_level: p.is_id_verified ? "full" : (p.is_verified ? "basic" : "none"),
				date_of_birth: p.date_of_birth || p.birthdate || null,
				photos: photos.map((ph: any) => ({
					id: Number(ph.id),
					url: filePathToUrl(ph.file_path),
					is_private: ph.is_private || false,
					is_primary: ph.is_primary || false,
					photo_type: ph.photo_type || "real",
				})),
				vouches: [],
				relationship_links: relationshipLinks.map((l: any) => ({
					id: Number(l.id),
					relationship_type: l.relationship_type,
					relationship_type_label:
						l.relationship_type.charAt(0).toUpperCase() +
						l.relationship_type.slice(1),
					visibility: l.visibility,
					visibility_label:
						l.visibility.charAt(0).toUpperCase() + l.visibility.slice(1),
					note: l.note,
					confirmed_at: l.confirmed_at?.toISOString(),
					is_confirmed: l.is_confirmed,
					requested_by_user_id: Number(l.requested_by_user_id),
					related_user: l.users_relationship_links_related_user_idTousers
						? {
								id: Number(l.users_relationship_links_related_user_idTousers.id),
								name: l.users_relationship_links_related_user_idTousers.name,
								display_name:
									l.users_relationship_links_related_user_idTousers
										.user_profiles?.[0]?.display_name,
								avatar_url:
									l.users_relationship_links_related_user_idTousers
										.user_profiles?.[0]?.avatar_url,
							}
						: null,
				})),
				scene_summary: null,
				journals: [],
      preferences: parseJsonField(p.preferences) || {},
      completion_percentage: completenessData.percentage || 0,
      profile_complete: completenessData.required_complete || false,
      completion_status: completenessData,
      verification: {
        email_verified: !!user.email_verified_at,
        is_verified: p.is_verified || false,
        is_id_verified: p.is_id_verified || false,
        verification_level: p.is_id_verified ? "full" : (p.is_verified ? "basic" : "none"),
      },
			},
		});
	} catch (error: any) {
		console.error("[GET /api/users/:id]", error.message);
		res.status(500).json({ message: "Failed to load profile" });
	}
});

export default router;
