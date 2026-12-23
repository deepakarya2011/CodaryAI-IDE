import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { loginSchema, registerSchema, type UserProfile } from '@nexus/shared';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/dbGuard.js';
import { AppError } from '../middleware/errorHandler.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { UserModel, type IUser } from '../models/User.js';
import { WorkspaceModel } from '../models/Workspace.js';
import { signAccessToken } from '../utils/jwt.js';

export const authRouter = Router();

function toUserProfile(user: IUser): UserProfile {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    avatarUrl: user.avatarUrl,
    preferences: user.preferences,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

authRouter.post(
  '/register',
  authRateLimiter,
  requireDatabase,
  validateBody(registerSchema),
  async (req, res, next) => {
    try {
      const { name, email, password } = req.body as {
        name: string;
        email: string;
        password: string;
      };

      const existing = await UserModel.findOne({ email });
      if (existing) {
        throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists.');
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const user = await UserModel.create({
        name,
        email,
        passwordHash,
      });

      // Provision a default workspace for new users
      await WorkspaceModel.create({
        ownerId: user._id,
        name: 'Default Workspace',
        slug: 'default-workspace',
        description: 'Primary development workspace',
      });

      const token = signAccessToken({
        sub: user._id.toString(),
        email: user.email,
        role: user.role,
      });

      res.status(201).json({
        token,
        user: toUserProfile(user),
      });
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  '/login',
  authRateLimiter,
  requireDatabase,
  validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const user = await UserModel.findOne({ email }).select('+passwordHash');
      if (!user) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      const token = signAccessToken({
        sub: user._id.toString(),
        email: user.email,
        role: user.role,
      });

      res.json({
        token,
        user: toUserProfile(user),
      });
    } catch (error) {
      next(error);
    }
  },
);

authRouter.get('/me', requireAuth, requireDatabase, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await UserModel.findById(req.user!.sub);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    res.json({ user: toUserProfile(user) });
  } catch (error) {
    next(error);
  }
});
