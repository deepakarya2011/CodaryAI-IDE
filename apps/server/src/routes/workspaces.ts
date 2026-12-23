import { Router } from 'express';
import mongoose from 'mongoose';
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  type WorkspaceDTO,
} from '@nexus/shared';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/dbGuard.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { ProjectModel } from '../models/Project.js';
import { WorkspaceModel, type IWorkspace } from '../models/Workspace.js';

export const workspacesRouter = Router();

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'workspace';
}

function toWorkspaceDTO(ws: IWorkspace, projectCount?: number): WorkspaceDTO {
  return {
    id: ws._id.toString(),
    ownerId: ws.ownerId.toString(),
    name: ws.name,
    slug: ws.slug,
    description: ws.description,
    activeProjectId: ws.activeProjectId ? ws.activeProjectId.toString() : null,
    layoutState: ws.layoutState,
    projectCount,
    createdAt: ws.createdAt.toISOString(),
    updatedAt: ws.updatedAt.toISOString(),
  };
}

workspacesRouter.use(requireAuth, requireDatabase);

workspacesRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const ownerId = req.user!.sub;
    const workspaces = await WorkspaceModel.find({ ownerId }).sort({ updatedAt: -1 });
    const counts = await ProjectModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { ownerId: new mongoose.Types.ObjectId(ownerId) } },
      { $group: { _id: '$workspaceId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));
    res.json({
      workspaces: workspaces.map((ws) => toWorkspaceDTO(ws, countMap.get(ws._id.toString()) ?? 0)),
    });
  } catch (error) {
    next(error);
  }
});

workspacesRouter.post(
  '/',
  validateBody(createWorkspaceSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerId = req.user!.sub;
      const { name, description } = req.body as { name: string; description?: string };
      let slug = slugify(name);
      const exists = await WorkspaceModel.exists({ ownerId, slug });
      if (exists) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }
      const ws = await WorkspaceModel.create({
        ownerId,
        name,
        slug,
        description,
      });
      res.status(201).json({ workspace: toWorkspaceDTO(ws, 0) });
    } catch (error) {
      next(error);
    }
  },
);

workspacesRouter.patch(
  '/:id',
  validateBody(updateWorkspaceSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params;
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid workspace ID.');
      }
      const ws = await WorkspaceModel.findOne({ _id: id, ownerId: req.user!.sub });
      if (!ws) {
        throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
      }
      const { name, description, activeProjectId, layoutState } = req.body;
      if (name !== undefined) ws.name = name;
      if (description !== undefined) ws.description = description;
      if (activeProjectId !== undefined) {
        ws.activeProjectId = activeProjectId
          ? new mongoose.Types.ObjectId(activeProjectId)
          : null;
      }
      if (layoutState) {
        ws.layoutState = { ...ws.layoutState, ...layoutState };
      }
      await ws.save();
      const count = await ProjectModel.countDocuments({ workspaceId: ws._id });
      res.json({ workspace: toWorkspaceDTO(ws, count) });
    } catch (error) {
      next(error);
    }
  },
);

workspacesRouter.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid workspace ID.');
    }
    const ws = await WorkspaceModel.findOneAndDelete({ _id: id, ownerId: req.user!.sub });
    if (!ws) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }
    await ProjectModel.deleteMany({ workspaceId: ws._id, ownerId: req.user!.sub });
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
