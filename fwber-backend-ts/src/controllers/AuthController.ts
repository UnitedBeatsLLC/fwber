import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../services/AuthService.js';
import { serialize } from '../lib/prisma.js';
import { AuthError } from '../lib/AuthError.js';
import { parseDateOfBirth, isAtLeastAge, MINIMUM_AGE } from '../lib/age.js';

// Password policy (security hardening 2026-12-04): >= 10 chars with upper,
// lower and digit. Applied to register AND reset — a reset must not weaken an
// account back below policy. (Completes the auth trio: rate limits, revocation,
// password policy.)
export const passwordPolicy = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .regex(/[a-z]/, 'Password needs a lowercase letter')
  .regex(/[A-Z]/, 'Password needs an uppercase letter')
  .regex(/[0-9]/, 'Password needs a digit');

const registerSchema = z
  .object({
    name: z.string().min(2),
    email: z.string().email(),
    password: passwordPolicy,
    referral_code: z.string().optional(),
    // Date of birth — REQUIRED since Dec 18, 2026 (Robert's ages order).
    // fwber is an 18+ service and registration is where that is enforced:
    // this schema is the API-level gate (AuthService.registerUser repeats
    // the check as defense in depth). Before this, registration collected
    // no DOB at all and nothing anywhere age-gated an account.
    date_of_birth: z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? 'Date of birth is required'
            : 'Date of birth must be a YYYY-MM-DD date string',
      })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be in YYYY-MM-DD format'),
  })
  .superRefine((data, ctx) => {
    const dob = parseDateOfBirth(data.date_of_birth);
    if (!dob) {
      ctx.addIssue({
        code: 'custom',
        path: ['date_of_birth'],
        message: 'Date of birth is not a valid date',
      });
      return;
    }
    if (dob.getTime() > Date.now()) {
      ctx.addIssue({
        code: 'custom',
        path: ['date_of_birth'],
        message: 'Date of birth cannot be in the future',
      });
      return;
    }
    if (!isAtLeastAge(dob, MINIMUM_AGE)) {
      ctx.addIssue({
        code: 'custom',
        path: ['date_of_birth'],
        message: 'You must be 18 or older to join fwber',
      });
    }
  });

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

const walletLoginSchema = z.object({
  wallet_address: z.string().min(32).max(128),
  signature: z.string().min(64).max(128),
  message: z.string().min(1).max(1024),
});

function readCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === name) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return undefined;
}

export class AuthController {
  private authService = new AuthService();

  register = async (req: Request, res: Response) => {
    try {
      const validated = registerSchema.parse(req.body);
      const result = await this.authService.registerUser(validated);

      res.status(201).json({
        access_token: result.token,
        token_type: 'Bearer',
        user: result.user,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ errors: error.issues });
      }
      if (error instanceof AuthError) {
        return res.status(error.status).json({ message: error.message });
      }
      // Infrastructure fault: log server-side, never leak internals to client.
      console.error('[Auth] register infrastructure error:', error);
      res.status(500).json({ message: 'Registration is temporarily unavailable. Please try again.' });
    }
  };

  login = async (req: Request, res: Response) => {
    try {
      const validated = loginSchema.parse(req.body);
      const result: any = await this.authService.loginUser(validated);

      if (result.two_factor && result.two_factor_token) {
        const secureAttr = process.env.NODE_ENV === 'production' ? '; Secure' : '';
        res.setHeader(
          'Set-Cookie',
          `fwber_2fa_challenge=${encodeURIComponent(result.two_factor_token)}; Path=/; Max-Age=300; HttpOnly; SameSite=Lax${secureAttr}`
        );
        return res.json({
          two_factor: true,
          two_factor_token: result.two_factor_token,
        });
      }

      res.json({
        access_token: result.token,
        token_type: 'Bearer',
        user: result.user,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ errors: error.issues });
      }
      if (error instanceof AuthError) {
        return res.status(error.status).json({ message: error.message });
      }
      // Infrastructure fault (DB/governance layer/unexpected): log the real
      // cause server-side and answer with a generic 500 so infra errors are
      // never dressed up as "bad credentials" (see AuthError docs).
      console.error('[Auth] login infrastructure error:', error);
      res.status(500).json({ message: 'Login is temporarily unavailable. Please try again.' });
    }
  };

  /**
   * POST /api/auth/two-factor-challenge & POST /api/two-factor-challenge
   * Complete TOTP or single-use recovery-code verification after password check.
   */
  twoFactorChallenge = async (req: Request, res: Response) => {
    try {
      const twoFactorToken =
        req.body?.two_factor_token ||
        readCookie(req.headers.cookie, 'fwber_2fa_challenge');

      const result = await this.authService.verifyTwoFactorChallenge({
        two_factor_token: twoFactorToken,
        code: req.body?.code,
        recovery_code: req.body?.recovery_code,
      });

      const secureAttr = process.env.NODE_ENV === 'production' ? '; Secure' : '';
      res.setHeader(
        'Set-Cookie',
        `fwber_2fa_challenge=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secureAttr}`
      );

      return res.json({
        token: result.token,
        access_token: result.token,
        token_type: 'Bearer',
        user: result.user,
      });
    } catch (error: any) {
      if (error instanceof AuthError) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error('[Auth] two-factor-challenge error:', error);
      return res.status(500).json({ message: 'Two-factor verification is temporarily unavailable.' });
    }
  };

  /**
   * GET /api/auth/wallet-nonce — issue a single-use nonce for wallet login.
   * The nonce is signed into the login message so replays die even inside the
   * timestamp freshness window (Muse hardening review).
   */
  walletNonce = async (_req: Request, res: Response) => {
    try {
      const nonce = await this.authService.issueWalletLoginNonce();
      res.json({ nonce, expires_in: 600 });
    } catch (error: any) {
      console.error('[Auth] wallet-nonce infrastructure error:', error);
      res.status(500).json({ message: 'Could not issue wallet login nonce.' });
    }
  };

  /**
   * POST /api/auth/login-wallet — ed25519 wallet signature login.
   * Mirrors login's response shape ({ access_token, token_type, user }) which
   * is exactly what fwber-frontend lib/auth-context.tsx consumes.
   */
  loginWallet = async (req: Request, res: Response) => {
    try {
      const validated = walletLoginSchema.parse(req.body);
      const result = await this.authService.loginUserWithWallet(validated);

      res.json({
        access_token: result.token,
        token_type: 'Bearer',
        user: result.user,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ errors: error.issues });
      }
      if (error instanceof AuthError) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error('[Auth] wallet-login infrastructure error:', error);
      res.status(500).json({ message: 'Wallet login is temporarily unavailable. Please try again.' });
    }
  };

  me = async (req: any, res: Response) => {
    res.json(serialize(req.user));
  };

  forgotPassword = async (req: Request, res: Response) => {
    try {
      const { email } = req.body;
      if (!email) return res.status(400).json({ message: 'Email is required' });

      await this.authService.requestPasswordReset(email);
      res.json({ message: 'If an account with that email exists, a reset link has been sent.' });
    } catch (error: any) {
      console.error('[Auth] forgotPassword infrastructure error:', error);
      // Keep the response identical to success — do not leak whether the
      // email exists, and do not leak internals.
      res.status(500).json({ message: 'If an account with that email exists, a reset link has been sent.' });
    }
  };

  resetPassword = async (req: Request, res: Response) => {
    try {
      const { token, password } = req.body;
      if (!token || !password) return res.status(400).json({ message: 'Token and password required' });
      const policyCheck = passwordPolicy.safeParse(password);
      if (!policyCheck.success) {
        return res.status(400).json({ message: policyCheck.error.issues[0]?.message || 'Password does not meet policy' });
      }

      await this.authService.executePasswordReset({ token, password });
      res.json({ success: true, message: 'Password has been reset successfully' });
    } catch (error: any) {
      if (error instanceof AuthError) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error('[Auth] resetPassword infrastructure error:', error);
      res.status(500).json({ message: 'Could not reset password. Please try again.' });
    }
  };
}
