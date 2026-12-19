'use client'

/**
 * FWBer Dashboard v2.4.0 — Consolidated Hub
 *
 * Design goals:
 * 1. Value-first: highest-traffic features always visible without scrolling
 * 2. Consolidated categories: related features grouped, subpages folded in
 * 3. Tooltips: every element that needs explanation gets one
 * 4. Progressive disclosure: secondary features behind expandable sections
 * 5. Single page: all 150+ routes reachable from one organized view
 *
 * Why data-driven: adding a feature = one line in the data array,
 * not a new JSX block. Keeps the file manageable as the platform grows.
 */

import { useAuth } from '@/lib/auth-context'
import ProtectedRoute from '@/components/ProtectedRoute'
import { api } from '@/lib/api/client'
import { useQuery } from '@tanstack/react-query'
import { useState, useMemo, useCallback, type ReactNode } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import {
  // Core nav
  Heart,
  MessageSquare,
  Users,
  TrendingUp,
  Clock,
  Crown,
  Sparkles,
  MapPin,
  Shield,
  Compass,
  Radio,
  Award,
  Wallet,
  Store,
  Wand2,
  Calendar,
  UserPlus,
  Eye,
  Star,
  Rocket,
  Gift,
  Lock,
  Phone,
  Share2,
  Settings,
  Bell,
  Plane,
  Search,
  Gavel,
  Flame,
  CheckCircle2,
  User,
  Palette,
  Lightbulb,
  Activity,
  // Additional icons
  Info,
  Globe,
  ScrollText,
  BarChart3,
  Trophy,
  FileWarning,
  Plug,
  Layers,
  LayoutGrid,
  X,
  ChevronDown,
  ChevronRight,
  Zap,
  Bookmark,
  Camera,
  Coffee,
  FileText,
  Fingerprint,
  Hash,
  Headphones,
  Key,
  Link2,
  List,
  Map,
  Mic,
  Navigation,
  Newspaper,
  Package,
  PenTool,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Target,
  ThumbsUp,
  Timer,
  Unlock,
  Video,
  Volume2,
} from 'lucide-react'

import ProfileCompletenessWidget from '@/components/ProfileCompletenessWidget'
import { AchievementsList } from '@/components/dashboard/AchievementsList'
import { DailyCheckinWidget } from '@/components/dashboard/DailyCheckinWidget'
import AppHeader from '@/components/AppHeader'
import { ActivityFeed } from '@/components/ActivityFeed'
import { DailyStreakModal } from '@/components/gamification/DailyStreakModal'
import QuestBoard from '@/components/quests/QuestBoard'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// ─── Types ────────────────────────────────────────────────────────────

interface DashboardStats {
  total_matches: number
  pending_matches: number
  accepted_matches: number
  conversations: number
  profile_views: number
  today_views: number
  match_score_avg: number
  response_rate: number
  days_active: number
  last_login: string
  current_streak: number
  streak_just_updated: boolean
  reverb_healthy?: boolean
  token_balance?: number
  completion_percentage?: number
}

interface FeatureItem {
  href: string
  title: string
  subtitle: string
  icon: ReactNode
  /** Shown in tooltip — set to '' to hide tooltip */
  tip?: string
  accent?: string
  /** Hide from "show all" unless expanded */
  secondary?: boolean
}

interface FeatureCategory {
  id: string
  label: string
  icon: ReactNode
  description: string
  items: FeatureItem[]
  /** Show collapsed by default (secondary categories) */
  collapsed?: boolean
}

// ─── Icon Helper (avoids repetition) ─────────────────────────────────

const I = {
  Heart: <Heart className="h-4 w-4" />,
  MessageSquare: <MessageSquare className="h-4 w-4" />,
  Users: <Users className="h-4 w-4" />,
  TrendingUp: <TrendingUp className="h-4 w-4" />,
  Clock: <Clock className="h-4 w-4" />,
  Crown: <Crown className="h-4 w-4" />,
  Sparkles: <Sparkles className="h-4 w-4" />,
  MapPin: <MapPin className="h-4 w-4" />,
  Shield: <Shield className="h-4 w-4" />,
  Compass: <Compass className="h-4 w-4" />,
  Radio: <Radio className="h-4 w-4" />,
  Award: <Award className="h-4 w-4" />,
  Wallet: <Wallet className="h-4 w-4" />,
  Store: <Store className="h-4 w-4" />,
  Wand2: <Wand2 className="h-4 w-4" />,
  Calendar: <Calendar className="h-4 w-4" />,
  UserPlus: <UserPlus className="h-4 w-4" />,
  Eye: <Eye className="h-4 w-4" />,
  Star: <Star className="h-4 w-4" />,
  Rocket: <Rocket className="h-4 w-4" />,
  Gift: <Gift className="h-4 w-4" />,
  Lock: <Lock className="h-4 w-4" />,
  Phone: <Phone className="h-4 w-4" />,
  Share2: <Share2 className="h-4 w-4" />,
  Settings: <Settings className="h-4 w-4" />,
  Bell: <Bell className="h-4 w-4" />,
  Plane: <Plane className="h-4 w-4" />,
  Search: <Search className="h-4 w-4" />,
  Gavel: <Gavel className="h-4 w-4" />,
  Flame: <Flame className="h-4 w-4" />,
  CheckCircle2: <CheckCircle2 className="h-4 w-4" />,
  User: <User className="h-4 w-4" />,
  Globe: <Globe className="h-4 w-4" />,
  ScrollText: <ScrollText className="h-4 w-4" />,
  BarChart3: <BarChart3 className="h-4 w-4" />,
  Trophy: <Trophy className="h-4 w-4" />,
  FileWarning: <FileWarning className="h-4 w-4" />,
  Plug: <Plug className="h-4 w-4" />,
  Layers: <Layers className="h-4 w-4" />,
  Zap: <Zap className="h-4 w-4" />,
  Bookmark: <Bookmark className="h-4 w-4" />,
  Camera: <Camera className="h-4 w-4" />,
  Coffee: <Coffee className="h-4 w-4" />,
  FileText: <FileText className="h-4 w-4" />,
  Fingerprint: <Fingerprint className="h-4 w-4" />,
  Hash: <Hash className="h-4 w-4" />,
  Headphones: <Headphones className="h-4 w-4" />,
  Key: <Key className="h-4 w-4" />,
  Link2: <Link2 className="h-4 w-4" />,
  List: <List className="h-4 w-4" />,
  Mic: <Mic className="h-4 w-4" />,
  Navigation: <Navigation className="h-4 w-4" />,
  Newspaper: <Newspaper className="h-4 w-4" />,
  Package: <Package className="h-4 w-4" />,
  PenTool: <PenTool className="h-4 w-4" />,
  QrCode: <QrCode className="h-4 w-4" />,
  ShieldCheck: <ShieldCheck className="h-4 w-4" />,
  ShoppingBag: <ShoppingBag className="h-4 w-4" />,
  Sliders: <Sliders className="h-4 w-4" />,
  Target: <Target className="h-4 w-4" />,
  ThumbsUp: <ThumbsUp className="h-4 w-4" />,
  Timer: <Timer className="h-4 w-4" />,
  Unlock: <Unlock className="h-4 w-4" />,
  Video: <Video className="h-4 w-4" />,
  Volume2: <Volume2 className="h-4 w-4" />,
  Lightbulb: <Lightbulb className="h-4 w-4" />,
  Activity: <Activity className="h-4 w-4" />,
  Palette: <Palette className="h-4 w-4" />,
  LayoutGrid: <LayoutGrid className="h-4 w-4" />,
}

// ─── Accent color system ─────────────────────────────────────────────

const ACCENTS: Record<string, { bg: string; icon: string; border: string; shadow: string }> = {
  pink: {
    bg: 'bg-pink-50 dark:bg-pink-950/30',
    icon: 'bg-gradient-to-br from-pink-400 to-rose-500 text-white',
    border: 'border-pink-200/50 dark:border-pink-800/30',
    shadow: 'shadow-pink-500/10',
  },
  purple: {
    bg: 'bg-purple-50 dark:bg-purple-950/30',
    icon: 'bg-gradient-to-br from-purple-400 to-violet-500 text-white',
    border: 'border-purple-200/50 dark:border-purple-800/30',
    shadow: 'shadow-purple-500/10',
  },
  blue: {
    bg: 'bg-blue-50 dark:bg-blue-950/30',
    icon: 'bg-gradient-to-br from-blue-400 to-cyan-500 text-white',
    border: 'border-blue-200/50 dark:border-blue-800/30',
    shadow: 'shadow-blue-500/10',
  },
  green: {
    bg: 'bg-emerald-50 dark:bg-emerald-950/30',
    icon: 'bg-gradient-to-br from-emerald-400 to-green-500 text-white',
    border: 'border-emerald-200/50 dark:border-emerald-800/30',
    shadow: 'shadow-emerald-500/10',
  },
  amber: {
    bg: 'bg-amber-50 dark:bg-amber-950/30',
    icon: 'bg-gradient-to-br from-amber-400 to-orange-500 text-white',
    border: 'border-amber-200/50 dark:border-amber-800/30',
    shadow: 'shadow-amber-500/10',
  },
  red: {
    bg: 'bg-red-50 dark:bg-red-950/30',
    icon: 'bg-gradient-to-br from-red-400 to-rose-500 text-white',
    border: 'border-red-200/50 dark:border-red-800/30',
    shadow: 'shadow-red-500/10',
  },
  slate: {
    bg: 'bg-slate-50 dark:bg-slate-900/30',
    icon: 'bg-gradient-to-br from-slate-400 to-gray-500 text-white',
    border: 'border-slate-200/50 dark:border-slate-700/30',
    shadow: 'shadow-slate-500/10',
  },
  orange: {
    bg: 'bg-orange-50 dark:bg-orange-950/30',
    icon: 'bg-gradient-to-br from-orange-400 to-amber-500 text-white',
    border: 'border-orange-200/50 dark:border-orange-800/30',
    shadow: 'shadow-orange-500/10',
  },
  cyan: {
    bg: 'bg-cyan-50 dark:bg-cyan-950/30',
    icon: 'bg-gradient-to-br from-cyan-400 to-teal-500 text-white',
    border: 'border-cyan-200/50 dark:border-cyan-800/30',
    shadow: 'shadow-cyan-500/10',
  },
  indigo: {
    bg: 'bg-indigo-50 dark:bg-indigo-950/30',
    icon: 'bg-gradient-to-br from-indigo-400 to-purple-500 text-white',
    border: 'border-indigo-200/50 dark:border-indigo-800/30',
    shadow: 'shadow-indigo-500/10',
  },
}

// ─── Data: All features organized by category ─────────────────────────
// PRIMARY categories are always visible. SECONDARY categories are collapsed by default.
// Adding a feature = one line. No JSX changes needed.

function getCategories(isModerator: boolean): FeatureCategory[] {
  return [
    // ═══ PRIMARY: Highest-value features ═══
    {
      id: 'discover',
      label: 'Discover & Match',
      icon: I.Heart,
      description: 'Find people and build connections',
      items: [
        {
          href: '/discover',
          title: 'Discover',
          subtitle: 'Browse people near you',
          icon: I.Compass,
          accent: 'purple',
          tip: 'Swipe through AI-powered recommendations based on your compatibility profile and proximity.',
        },
        {
          href: '/matches',
          title: 'Matches',
          subtitle: 'Your mutual connections',
          icon: I.Heart,
          accent: 'pink',
          tip: 'People who liked you back. Start a conversation or plan a date.',
        },
        {
          href: '/nearby',
          title: 'Nearby Radar',
          subtitle: "Who's around right now",
          icon: I.MapPin,
          accent: 'green',
          tip: 'Real-time proximity feed showing active users in your area (fuzzy location — never exact).',
        },
        {
          href: '/who-likes-you',
          title: 'Admirers',
          subtitle: 'See who likes you',
          icon: I.Eye,
          accent: 'amber',
          tip: 'Unlock with Premium to see everyone who has liked your profile before you match.',
        },
        {
          href: '/recommendations',
          title: 'For You',
          subtitle: 'AI-curated picks',
          icon: I.Sparkles,
          accent: 'purple',
          tip: 'Personalized daily recommendations based on your behavior, not just swipes.',
        },
        {
          href: '/profile-views',
          title: 'Profile Views',
          subtitle: 'Who checked you out',
          icon: I.BarChart3,
          accent: 'blue',
          tip: 'See who viewed your profile and how often. Great for gauging your visibility.',
        },
        {
          href: '/matching',
          title: 'Compatibility',
          subtitle: '95 value questions',
          icon: I.Target,
          accent: 'indigo',
          tip: 'Answer our personality questionnaire to improve match quality. More questions = better matches.',
        },
        {
          href: '/search',
          title: 'Search',
          subtitle: 'Find specific people',
          icon: I.Search,
          accent: 'slate',
          tip: 'Search by name, interests, location, or hashtags.',
        },
        {
          href: '/matching/nfc',
          title: 'NFC Tap',
          subtitle: 'Tap phones to connect',
          icon: I.Zap,
          accent: 'cyan',
          secondary: true,
          tip: "Hold your phone near someone's to instantly exchange profiles. Great for events.",
        },
      ],
    },
    {
      id: 'chat',
      label: 'Chat & Social',
      icon: I.MessageSquare,
      description: 'Conversations, friends, and community',
      items: [
        {
          href: '/messages',
          title: 'Messages',
          subtitle: 'Private conversations',
          icon: I.MessageSquare,
          accent: 'blue',
          tip: 'End-to-end encrypted direct messages. Photos unlock progressively as trust builds.',
        },
        {
          href: '/friends',
          title: 'Friends',
          subtitle: 'Your inner circle',
          icon: I.UserPlus,
          accent: 'green',
          tip: 'Manage your friend list. Friends see more of your profile than strangers.',
        },
        {
          href: '/groups',
          title: 'Groups',
          subtitle: 'Interest communities',
          icon: I.Users,
          accent: 'purple',
          tip: 'Join or create groups around shared interests. Group matching helps you find your people.',
        },
        {
          href: '/topics',
          title: 'Topics',
          subtitle: 'Discussion threads',
          icon: I.Hash,
          accent: 'slate',
          tip: 'Topic-based discussion boards. Follow topics to see relevant conversations in your feed.',
        },
        {
          href: '/chatrooms',
          title: 'Chatrooms',
          subtitle: 'Public group chats',
          icon: I.Radio,
          accent: 'pink',
          tip: 'Open group conversations on any topic. Drop in, chat, and meet new people.',
        },
        {
          href: '/activity',
          title: 'Activity',
          subtitle: 'Recent interactions',
          icon: I.Activity,
          accent: 'blue',
          tip: 'A timeline of likes, matches, comments, and other interactions with your profile.',
        },
        {
          href: '/bulletin-boards',
          title: 'Bulletins',
          subtitle: 'Community board',
          icon: I.Newspaper,
          accent: 'slate',
          secondary: true,
          tip: 'Post public announcements, questions, or events for the community.',
        },
        {
          href: '/spaces',
          title: 'Live Spaces',
          subtitle: 'Ephemeral gatherings',
          icon: I.Headphones,
          accent: 'purple',
          secondary: true,
          tip: 'Temporary audio rooms that disappear after the event ends.',
        },
      ],
    },
    {
      id: 'local',
      label: 'Local & Events',
      icon: I.MapPin,
      description: "What's happening around you",
      items: [
        {
          href: '/events',
          title: 'Events',
          subtitle: 'Meetups & gatherings',
          icon: I.Calendar,
          accent: 'purple',
          tip: 'Local events, mixers, and meetups. RSVP and see who else is going.',
        },
        {
          href: '/local-pulse',
          title: 'Local Pulse',
          subtitle: 'Area vibes & activity',
          icon: I.Radio,
          accent: 'green',
          tip: 'Real-time sentiment and activity feed for your neighborhood. See what people are talking about.',
        },
        {
          href: '/places',
          title: 'Places',
          subtitle: 'Venues & hangouts',
          icon: I.Coffee,
          accent: 'orange',
          tip: 'Discover bars, cafés, and hangouts popular with the fwber community.',
        },
        {
          href: '/deals',
          title: 'Deals',
          subtitle: 'Local merchant offers',
          icon: I.ShoppingBag,
          accent: 'amber',
          tip: 'Exclusive discounts and perks from partner businesses near you.',
        },
        {
          href: '/date-ideas',
          title: 'Date Ideas',
          subtitle: 'Outing inspiration',
          icon: I.Lightbulb,
          accent: 'pink',
          tip: 'Curated date ideas based on your interests, location, and budget.',
        },
        {
          href: '/date-planner',
          title: 'Date Planner',
          subtitle: 'Plan your outing',
          icon: I.Calendar,
          accent: 'pink',
          secondary: true,
          tip: 'Build a complete date itinerary with reservations, timing, and backup plans.',
        },
        {
          href: '/conference-pulse',
          title: 'Conference',
          subtitle: 'Event channels',
          icon: I.Radio,
          accent: 'blue',
          secondary: true,
          tip: 'Real-time channels for conventions, conferences, and large events.',
        },
        {
          href: '/proximity-chatrooms',
          title: 'Proximity Chat',
          subtitle: 'Geo-fenced chat',
          icon: I.MapPin,
          accent: 'green',
          secondary: true,
          tip: 'Chat rooms tied to physical locations. Only people nearby can join.',
        },
      ],
    },

    // ═══ SECONDARY: Important but not daily-use ═══
    {
      id: 'wingman',
      label: 'AI Wingman',
      icon: I.Wand2,
      description: '12 AI coaching tools to level up your game',
      collapsed: true,
      items: [
        {
          href: '/studio',
          title: 'Studio',
          subtitle: 'All AI tools hub',
          icon: I.Wand2,
          accent: 'purple',
          tip: 'Central hub for all 12 AI coaching and creative tools.',
        },
        {
          href: '/wingman/roast',
          title: 'Profile Roast',
          subtitle: 'Constructive critique',
          icon: I.Flame,
          accent: 'red',
          tip: "Get honest feedback on your profile. The AI tells you what works and what doesn't.",
        },
        {
          href: '/wingman/ice-breaker',
          title: 'Ice Breakers',
          subtitle: 'Opening lines',
          icon: I.Sparkles,
          accent: 'blue',
          tip: "AI-generated conversation starters tailored to each match's profile.",
        },
        {
          href: '/wingman/draft-analysis',
          title: 'Draft Analyzer',
          subtitle: 'Pre-flight check',
          icon: I.PenTool,
          accent: 'indigo',
          tip: 'Analyze your message before sending. Catch red flags and improve tone.',
        },
        {
          href: '/wingman/vibe-check',
          title: 'Vibe Check',
          subtitle: 'Tone scanner',
          icon: I.Activity,
          accent: 'green',
          tip: 'Scan a conversation to see the emotional tone and get suggestions.',
        },
        {
          href: '/wingman/vibe',
          title: 'Room Vibe',
          subtitle: 'Read the room',
          icon: I.Eye,
          accent: 'cyan',
          tip: 'Analyze group chat dynamics to find the best time to jump in.',
        },
        {
          href: '/wingman/compatibility',
          title: 'Deep Dive',
          subtitle: 'Match analysis',
          icon: I.Target,
          accent: 'indigo',
          tip: 'Deep compatibility analysis explaining exactly why you match.',
        },
        {
          href: '/wingman/cosmic',
          title: 'Cosmic',
          subtitle: 'Astro chemistry',
          icon: I.Star,
          accent: 'purple',
          secondary: true,
          tip: 'Astrological compatibility analysis. Fun and surprisingly accurate.',
        },
        {
          href: '/wingman/fortune',
          title: 'Fortune',
          subtitle: 'Love predictions',
          icon: I.Sparkles,
          accent: 'pink',
          secondary: true,
          tip: 'Playful fortune-telling for your love life. Entertainment, not science.',
        },
        {
          href: '/wingman/nemesis',
          title: 'Nemesis',
          subtitle: 'Brutal honesty',
          icon: I.Flame,
          accent: 'red',
          secondary: true,
          tip: 'The tough-love mode. Get the unfiltered truth about your profile.',
        },
        {
          href: '/wingman/date-ideas',
          title: 'Date Architect',
          subtitle: 'AI date planning',
          icon: I.Calendar,
          accent: 'purple',
          secondary: true,
          tip: "AI-planned dates customized to both people's interests and your city.",
        },
        {
          href: '/ice-breakers',
          title: 'Opener Bank',
          subtitle: 'Community openers',
          icon: I.Lightbulb,
          accent: 'blue',
          secondary: true,
          tip: 'Community-curated conversation starters ranked by effectiveness.',
        },
        {
          href: '/content-generation',
          title: 'Content Gen',
          subtitle: 'AI writing',
          icon: I.PenTool,
          accent: 'indigo',
          secondary: true,
          tip: 'AI-powered bio writing, message drafting, and profile optimization.',
        },
      ],
    },
    {
      id: 'economy',
      label: 'Tokens & Premium',
      icon: I.Wallet,
      description: 'Wallet, premium, boosts, and rewards',
      collapsed: true,
      items: [
        {
          href: '/wallet',
          title: 'Wallet',
          subtitle: 'FWB tokens & Solana',
          icon: I.Wallet,
          accent: 'green',
          tip: 'Manage your FWB token balance. Bridge to Solana for real-world value.',
        },
        {
          href: '/premium',
          title: 'Premium',
          subtitle: 'Upgrade your tier',
          icon: I.Crown,
          accent: 'amber',
          tip: 'Unlock unlimited likes, see who liked you, advanced filters, and more.',
        },
        {
          href: '/boosts',
          title: 'Boosts',
          subtitle: 'Profile spotlight',
          icon: I.Rocket,
          accent: 'orange',
          tip: 'Put your profile at the top of the stack for 30 minutes. 10x more visibility.',
        },
        {
          href: '/gifts',
          title: 'Gifts',
          subtitle: 'Send virtual gifts',
          icon: I.Gift,
          accent: 'pink',
          tip: 'Send tokens, virtual gifts, and real-world perks to people you like.',
        },
        {
          href: '/referrals',
          title: 'Refer & Earn',
          subtitle: 'Invite friends',
          icon: I.Share2,
          accent: 'green',
          tip: 'Share your referral link. Both of you earn tokens when they sign up.',
        },
        {
          href: '/unlocks',
          title: 'Unlocks',
          subtitle: 'Perks & features',
          icon: I.Unlock,
          accent: 'amber',
          secondary: true,
          tip: "Track what you've unlocked with tokens and viral sharing.",
        },
        {
          href: '/leaderboard',
          title: 'Leaderboard',
          subtitle: 'Top members',
          icon: I.Trophy,
          accent: 'amber',
          secondary: true,
          tip: 'Community rankings by tokens, activity, and reputation.',
        },
        {
          href: '/share-unlock',
          title: 'Share Streaks',
          subtitle: 'Viral rewards',
          icon: I.Share2,
          accent: 'purple',
          secondary: true,
          tip: 'Share to unlock exclusive features. Streak sharing gives bigger rewards.',
        },
      ],
    },
    {
      id: 'profile',
      label: 'Profile & Identity',
      icon: I.User,
      description: 'Your presence, trust, and verification',
      collapsed: true,
      items: [
        {
          href: '/profile',
          title: 'My Profile',
          subtitle: 'View your page',
          icon: I.User,
          accent: 'blue',
          tip: "Preview how others see your profile. Make sure it's looking its best.",
        },
        {
          href: '/profile/edit',
          title: 'Edit Profile',
          subtitle: 'Update your info',
          icon: I.PenTool,
          accent: 'blue',
          tip: 'Update your bio, interests, photos, and preferences.',
        },
        {
          href: '/photos',
          title: 'Photos & Avatars',
          subtitle: 'Gallery & AI studio',
          icon: I.Camera,
          accent: 'pink',
          tip: 'Manage photos, generate AI avatars, and control who sees what.',
        },
        {
          href: '/identity',
          title: 'Identity Hub',
          subtitle: 'Zero-knowledge proofs',
          icon: I.Fingerprint,
          accent: 'indigo',
          tip: "Prove you're real without revealing who you are. Anti-catfish protection.",
        },
        {
          href: '/reputation',
          title: 'Reputation',
          subtitle: 'Trust score',
          icon: I.Award,
          accent: 'amber',
          tip: 'Your trust score based on vouches, verification, and community behavior.',
        },
        {
          href: '/vouch',
          title: 'Vouch',
          subtitle: 'Endorse friends',
          icon: I.ThumbsUp,
          accent: 'green',
          tip: 'Vouch for people you know. Builds trust for both of you.',
        },
        {
          href: '/achievements',
          title: 'Achievements',
          subtitle: 'Badges & rewards',
          icon: I.Trophy,
          accent: 'amber',
          secondary: true,
          tip: 'Complete challenges to earn badges and token rewards.',
        },
        {
          href: '/scrapbook',
          title: 'Scrapbook',
          subtitle: 'Saved memories',
          icon: I.Bookmark,
          accent: 'pink',
          secondary: true,
          tip: 'Save and organize your favorite moments and conversations.',
        },
        {
          href: '/journal',
          title: 'Field Notes',
          subtitle: 'Private journal',
          icon: I.ScrollText,
          accent: 'slate',
          secondary: true,
          tip: 'Private notes and reflections. Encrypted, only you can see them.',
        },
      ],
    },

    // ═══ TERTIARY: Admin, settings, niche ═══
    {
      id: 'safety',
      label: 'Safety & Settings',
      icon: I.Shield,
      description: 'Privacy, security, and platform controls',
      collapsed: true,
      items: [
        {
          href: '/safety',
          title: 'Safety Center',
          subtitle: 'Tools & resources',
          icon: I.Shield,
          accent: 'red',
          tip: 'Safe Walk, emergency contacts, blocking, and reporting tools.',
        },
        {
          href: '/settings',
          title: 'All Settings',
          subtitle: 'Platform config',
          icon: I.Sliders,
          accent: 'slate',
          tip: 'Master settings hub — notification prefs, privacy, security, account, and more.',
        },
        {
          href: '/settings/privacy',
          title: 'Privacy',
          subtitle: 'Stealth & visibility',
          icon: I.Lock,
          accent: 'red',
          tip: 'Control who sees your profile, location precision, and online status.',
        },
        {
          href: '/settings/security',
          title: 'Security',
          subtitle: '2FA & decoy mode',
          icon: I.ShieldCheck,
          accent: 'red',
          tip: 'Two-factor auth, E2EE keys, decoy mode for emergencies, and login alerts.',
        },
        {
          href: '/settings/blocked',
          title: 'Blocked Users',
          subtitle: 'Your blacklist',
          icon: I.FileWarning,
          accent: 'red',
          secondary: true,
          tip: "Manage your block list. Blocked users can't see or contact you.",
        },
        {
          href: '/settings/vault',
          title: 'Vault',
          subtitle: 'Encrypted storage',
          icon: I.Lock,
          accent: 'indigo',
          secondary: true,
          tip: "Zero-knowledge encrypted file storage. Even we can't see what's inside.",
        },
        {
          href: '/settings/hardware',
          title: 'BLE Token',
          subtitle: 'Wearable safety key',
          icon: I.Key,
          accent: 'cyan',
          secondary: true,
          tip: 'Pair a Bluetooth safety wearable for emergency alerts and quick auth.',
        },
        {
          href: '/reports',
          title: 'Safety Reports',
          subtitle: 'Incident status',
          icon: I.FileWarning,
          accent: 'red',
          secondary: true,
          tip: "Track the status of reports you've submitted.",
        },
      ],
    },
    {
      id: 'commerce',
      label: 'Merchant & Commerce',
      icon: I.Store,
      description: 'Marketplace, storefronts, and business tools',
      collapsed: true,
      items: [
        {
          href: '/marketplace',
          title: 'Marketplace',
          subtitle: 'Browse products',
          icon: I.ShoppingBag,
          accent: 'orange',
          tip: 'Local products, perks, and experiences from partner merchants.',
        },
        {
          href: '/merchant/dashboard',
          title: 'Merchant Hub',
          subtitle: 'Storefront admin',
          icon: I.Store,
          accent: 'orange',
          tip: 'Manage your business profile, inventory, promotions, and analytics.',
        },
        {
          href: '/merchant/register',
          title: 'Become a Merchant',
          subtitle: 'List your business',
          icon: I.Plug,
          accent: 'green',
          secondary: true,
          tip: 'Register your business to offer deals and perks to fwber members.',
        },
        {
          href: '/merchant/promotions',
          title: 'Promotions',
          subtitle: 'Launch campaigns',
          icon: I.Flame,
          accent: 'amber',
          secondary: true,
          tip: 'Create targeted promotions based on neighborhood sentiment and crowd analytics.',
        },
        {
          href: '/merchant/vibe',
          title: 'Vibe Intel',
          subtitle: 'Crowd analytics',
          icon: I.BarChart3,
          accent: 'purple',
          secondary: true,
          tip: 'Real-time sentiment analysis of the crowd around your business.',
        },
        {
          href: '/commerce',
          title: 'Commerce Hub',
          subtitle: 'Business overview',
          icon: I.Package,
          accent: 'orange',
          secondary: true,
          tip: 'Overview of all business and commerce features.',
        },
      ],
    },
    {
      id: 'governance',
      label: 'Community & Admin',
      icon: I.Gavel,
      description: 'Moderation, federation, and platform governance',
      collapsed: true,
      items: [
        ...(isModerator
          ? [
              {
                href: '/moderation',
                title: 'Moderation',
                subtitle: 'Report queue',
                icon: I.Gavel,
                accent: 'red',
                tip: 'Review flagged content and user reports.',
              },
              {
                href: '/admin/monitoring',
                title: 'System Monitor',
                subtitle: 'Health telemetry',
                icon: I.Activity,
                accent: 'purple',
                tip: 'Real-time system health, autonomous actions, and performance metrics.',
              },
              {
                href: '/admin/dashboard',
                title: 'Admin Dashboard',
                subtitle: 'Platform overview',
                icon: I.BarChart3,
                accent: 'purple',
                tip: 'Administrative overview — users, content, and system configuration.',
              },
            ]
          : []),
        {
          href: '/federation',
          title: 'Federation',
          subtitle: 'ActivityPub / Fediverse',
          icon: I.Globe,
          accent: 'blue',
          tip: 'Connect with Mastodon, Pleroma, and other Fediverse platforms.',
        },
        {
          href: '/council',
          title: 'Council',
          subtitle: 'Proposals & appeals',
          icon: I.Gavel,
          accent: 'slate',
          secondary: true,
          tip: 'Community governance — vote on proposals and appeal moderation decisions.',
        },
        {
          href: '/operations',
          title: 'Operations',
          subtitle: 'Platform ops',
          icon: I.Sliders,
          accent: 'slate',
          secondary: true,
          tip: 'Internal platform operations and maintenance tools.',
        },
        {
          href: '/analytics',
          title: 'Analytics',
          subtitle: 'Your performance',
          icon: I.BarChart3,
          accent: 'blue',
          secondary: true,
          tip: 'Personal analytics — profile views, match rate, and engagement trends.',
        },
        {
          href: '/feedback',
          title: 'Feedback',
          subtitle: 'Tell us anything',
          icon: I.Lightbulb,
          accent: 'slate',
          secondary: true,
          tip: 'Direct line to the development team. Feature requests, bugs, and ideas.',
        },
      ],
    },
    {
      id: 'misc',
      label: 'More Tools',
      icon: I.LayoutGrid,
      description: 'Additional features and utilities',
      collapsed: true,
      items: [
        {
          href: '/video',
          title: 'Video Calls',
          subtitle: 'Encrypted WebRTC',
          icon: I.Video,
          accent: 'blue',
          tip: 'End-to-end encrypted video calls with your matches.',
        },
        {
          href: '/burner',
          title: 'Burner Links',
          subtitle: 'Disposable sharing',
          icon: I.QrCode,
          accent: 'red',
          tip: 'Create temporary QR codes and links that expire automatically.',
        },
        {
          href: '/proximity',
          title: 'Proximity Alerts',
          subtitle: 'Close encounters',
          icon: I.Navigation,
          accent: 'green',
          secondary: true,
          tip: "Get notified when someone you've liked is nearby (mutual opt-in only).",
        },
        {
          href: '/tier-demo',
          title: 'Tier Demo',
          subtitle: 'Relationship tiers',
          icon: I.Layers,
          accent: 'purple',
          secondary: true,
          tip: 'Interactive demo of the relationship tier system — Stranger → Friend → Confidant.',
        },
        {
          href: '/integrations',
          title: 'Connected Apps',
          subtitle: 'OAuth & contacts',
          icon: I.Plug,
          accent: 'slate',
          secondary: true,
          tip: 'Link external accounts and sync contacts to find friends.',
        },
        {
          href: '/help',
          title: 'Help Center',
          subtitle: 'Guides & FAQs',
          icon: I.FileText,
          accent: 'slate',
          secondary: true,
          tip: 'User manual, FAQs, and how-to guides.',
        },
        {
          href: '/support',
          title: 'Support',
          subtitle: 'Legal & policies',
          icon: I.ShieldCheck,
          accent: 'slate',
          secondary: true,
          tip: 'Terms of service, privacy policy, and contact information.',
        },
      ],
    },
  ]
}

// ─── Main Component ───────────────────────────────────────────────────

export default function DashboardPage() {
  const { user, token, isAuthenticated } = useAuth()
  const [isStreakModalOpen, setIsStreakModalOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('all')
  const [showAll, setShowAll] = useState(false)
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set())

  const isModerator = (user as any)?.is_moderator

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['dashboard-stats'],
    enabled: isAuthenticated && !!token,
    queryFn: async () => {
      try {
        const data = await api.get<DashboardStats>('/dashboard/stats')
        if (data?.streak_just_updated) setIsStreakModalOpen(true)
        return data || null
      } catch {
        return null
      }
    },
  })

  const categories = useMemo(() => getCategories(isModerator), [isModerator])

  const filteredCategories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    return categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((item) => {
          if (activeCategory !== 'all' && cat.id !== activeCategory) return false
          if (
            q &&
            !item.title.toLowerCase().includes(q) &&
            !item.subtitle.toLowerCase().includes(q)
          )
            return false
          return true
        }),
      }))
      .filter((cat) => cat.items.length > 0)
  }, [categories, searchQuery, activeCategory])

  const toggleCategory = useCallback((id: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const dailyStreak = stats?.current_streak || 0

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-muted/50 dark:bg-background">
        <AppHeader />
        <DailyStreakModal
          isOpen={isStreakModalOpen}
          currentStreak={dailyStreak}
          onClose={() => setIsStreakModalOpen(false)}
        />

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {/* The old non-blocking DobRetrofillBanner stood here. Ruling 1c
              (Robert, Dec 18, 2026) superseded it: DOB-less accounts are
              hard-gated to /dob-required by components/DobGate.tsx + the
              backend gate, so no dashboard prompt remains. */}
          {/* ── Greeting ── */}
          <div className="mb-6">
            <h1 className="text-2xl font-bold text-foreground">
              Hey, {(user as any)?.display_name || (user as any)?.name || 'there'} 👋
            </h1>
            <p className="mt-1 text-muted-foreground">
              Everything you need — organized by what matters most.
            </p>
          </div>

          {/* ── Key Metrics ── */}
          {statsLoading ? (
            <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
              ))}
            </div>
          ) : (
            <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
              <MetricCard
                href="/matches"
                icon={<Heart className="h-5 w-5" />}
                value={stats?.total_matches || 0}
                label="Matches"
                detail={`${stats?.pending_matches || 0} pending`}
                accent="pink"
                tip="People who mutually liked you. Click to see your match list."
              />
              <MetricCard
                href="/messages"
                icon={<MessageSquare className="h-5 w-5" />}
                value={stats?.conversations || 0}
                label="Chats"
                detail={`${stats?.response_rate || 0}% response`}
                accent="blue"
                tip="Active conversations. Your response rate affects your visibility."
              />
              <MetricCard
                href="/profile-views"
                icon={<Eye className="h-5 w-5" />}
                value={stats?.profile_views || 0}
                label="Views"
                detail={`${stats?.today_views || 0} today`}
                accent="green"
                tip="Total profile views. More views = more potential matches."
              />
              <MetricCard
                href="/matching"
                icon={<TrendingUp className="h-5 w-5" />}
                value={`${stats?.match_score_avg || 0}%`}
                label="Compatibility"
                detail="avg score"
                accent="purple"
                tip="Your average compatibility score across all matches. Higher = better connections."
              />
              <MetricCard
                href="/daily-checkin"
                icon={<Flame className="h-5 w-5" />}
                value={dailyStreak}
                label="Streak"
                detail={dailyStreak > 0 ? 'days active' : 'Start today!'}
                accent="orange"
                tip="Daily check-in streak. Longer streaks = bonus tokens and better visibility."
              />
            </div>
          )}

          {/* ── Activity + Sidebar ── */}
          <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <QuestBoard />
              <DailyCheckinWidget />
              <ActivityFeed maxItems={5} showRefresh />
            </div>
            <div className="space-y-4">
              <ProfileCompletenessWidget />
              <AchievementsList />
            </div>
          </div>

          {/* ── Feature Browser ── */}
          <div className="mb-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-lg font-bold text-foreground">
                Explore{' '}
                <span className="bg-gradient-to-r from-purple-500 to-pink-500 bg-clip-text text-transparent">
                  fwber
                </span>
              </h3>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder="Search features..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-9 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 sm:w-56"
                  />
                </div>
              </div>
            </div>

            {/* Category Filter Pills */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button
                onClick={() => setActiveCategory('all')}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${
                  activeCategory === 'all'
                    ? 'bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm'
                    : 'border border-border bg-card text-muted-foreground hover:border-purple-300'
                }`}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(activeCategory === cat.id ? 'all' : cat.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${
                    activeCategory === cat.id
                      ? 'bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm'
                      : 'border border-border bg-card text-muted-foreground hover:border-purple-300'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* ── Feature Categories ── */}
          <div className="space-y-4">
            {filteredCategories.map((cat) => {
              const isExpanded =
                expandedCategories.has(cat.id) || searchQuery.length > 0 || activeCategory !== 'all'
              const visibleItems = isExpanded ? cat.items : cat.items.filter((i) => !i.secondary)
              const hiddenCount = cat.items.length - visibleItems.length

              return (
                <div
                  key={cat.id}
                  className="overflow-hidden rounded-2xl border border-border bg-card"
                >
                  {/* Category Header */}
                  <button
                    onClick={() => toggleCategory(cat.id)}
                    className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-purple-500/10 to-pink-500/10 text-purple-600 dark:text-purple-400">
                      {cat.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-semibold text-foreground">{cat.label}</h4>
                      <p className="text-xs text-muted-foreground">{cat.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {cat.items.length} features
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-muted-foreground transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {/* Feature Grid */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="grid grid-cols-2 gap-2 px-4 pb-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                          {visibleItems.map((item) => (
                            <FeatureTile key={item.href} item={item} />
                          ))}
                        </div>
                        {hiddenCount > 0 && !isExpanded && (
                          <button
                            onClick={() => toggleCategory(cat.id)}
                            className="flex w-full items-center justify-center gap-1 border-t border-border py-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            Show {hiddenCount} more <ChevronDown className="h-3 w-3" />
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        </main>
      </div>
    </ProtectedRoute>
  )
}

// ─── Sub-Components ───────────────────────────────────────────────────

function MetricCard({
  href,
  icon,
  value,
  label,
  detail,
  accent,
  tip,
}: {
  href: string
  icon: ReactNode
  value: number | string
  label: string
  detail: string
  accent: string
  tip?: string
}) {
  const a = ACCENTS[accent] || ACCENTS.purple
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href={href} prefetch={false} className="group block">
          <motion.div
            whileHover={{ y: -2, scale: 1.01 }}
            className={`rounded-2xl border ${a.border} ${a.bg} p-4 transition-all duration-200 hover:shadow-md`}
          >
            <div className={`mb-2 inline-flex rounded-xl p-2 ${a.icon} shadow-sm`}>{icon}</div>
            <div className="text-xl font-bold leading-none text-foreground">{value}</div>
            <div className="mt-1 text-xs font-medium text-muted-foreground">{label}</div>
            <div className="text-[10px] text-muted-foreground/70">{detail}</div>
          </motion.div>
        </Link>
      </TooltipTrigger>
      {tip && (
        <TooltipContent side="bottom" className="max-w-[200px] text-xs">
          {tip}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

function FeatureTile({ item }: { item: FeatureItem }) {
  const a = ACCENTS[item.accent || 'slate'] || ACCENTS.slate
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href={item.href} prefetch={false} className="group block">
          <motion.div
            whileHover={{ y: -2, scale: 1.02 }}
            className={`flex items-start gap-2.5 rounded-xl border ${a.border} ${a.bg} h-full p-3 transition-all duration-200 hover:shadow-md`}
          >
            <div
              className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${a.icon} text-sm shadow-sm`}
            >
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <h5 className="text-xs font-semibold leading-tight text-foreground">{item.title}</h5>
              <p className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-muted-foreground">
                {item.subtitle}
              </p>
            </div>
          </motion.div>
        </Link>
      </TooltipTrigger>
      {item.tip && (
        <TooltipContent side="bottom" className="max-w-[220px] text-xs">
          {item.tip}
        </TooltipContent>
      )}
    </Tooltip>
  )
}
