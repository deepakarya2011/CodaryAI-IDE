import { Router } from 'express';
import mongoose from 'mongoose';
import {
  PROJECT_TEMPLATE_CATALOG,
  createProjectSchema,
  updateProjectSchema,
  type ProjectDTO,
} from '@nexus/shared';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/dbGuard.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { ProjectModel, type IProject } from '../models/Project.js';
import { ProjectSettingsModel } from '../models/ProjectSettings.js';
import { WorkspaceModel } from '../models/Workspace.js';

export const projectsRouter = Router();

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'project';
}

function toProjectDTO(project: IProject): ProjectDTO {
  return {
    id: project._id.toString(),
    ownerId: project.ownerId.toString(),
    workspaceId: project.workspaceId.toString(),
    name: project.name,
    slug: project.slug,
    description: project.description,
    template: project.template,
    localPath: project.localPath ?? null,
    language: project.language,
    framework: project.framework,
    gitBranch: project.gitBranch,
    tags: project.tags,
    pinned: project.pinned,
    bridgeConnected: false, // Phase 2 Local Bridge will update live connection state
    lastOpenedAt: project.lastOpenedAt.toISOString(),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

projectsRouter.get('/templates', (_req, res) => {
  res.json({ templates: PROJECT_TEMPLATE_CATALOG });
});

projectsRouter.use(requireAuth, requireDatabase);

projectsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const filter: Record<string, unknown> = { ownerId: req.user!.sub };
    if (typeof req.query.workspaceId === 'string' && mongoose.isValidObjectId(req.query.workspaceId)) {
      filter.workspaceId = req.query.workspaceId;
    }
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
        { language: { $regex: escaped, $options: 'i' } },
      ];
    }

    const projects = await ProjectModel.find(filter)
      .sort({ pinned: -1, lastOpenedAt: -1 })
      .limit(100);
    res.json({ projects: projects.map(toProjectDTO) });
  } catch (error) {
    next(error);
  }
});

projectsRouter.post(
  '/',
  validateBody(createProjectSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerId = req.user!.sub;
      const input = req.body;
      if (!mongoose.isValidObjectId(input.workspaceId)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid workspace ID.');
      }

      const workspace = await WorkspaceModel.findOne({ _id: input.workspaceId, ownerId });
      if (!workspace) {
        throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
      }

      const templateInfo = PROJECT_TEMPLATE_CATALOG.find((t) => t.id === input.template);
      let slug = slugify(input.name);
      const exists = await ProjectModel.exists({ ownerId, workspaceId: workspace._id, slug });
      if (exists) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }

      const project = await ProjectModel.create({
        ownerId,
        workspaceId: workspace._id,
        name: input.name,
        slug,
        description: input.description,
        template: input.template,
        localPath: input.localPath ?? null,
        language: input.language || templateInfo?.language || 'typescript',
        framework: input.framework || templateInfo?.framework,
        lastOpenedAt: new Date(),
      });

      await ProjectSettingsModel.create({
        ownerId,
        projectId: project._id,
      });

      workspace.activeProjectId = project._id;
      await workspace.save();

      res.status(201).json({ project: toProjectDTO(project) });
    } catch (error) {
      next(error);
    }
  },
);

projectsRouter.patch(
  '/:id',
  validateBody(updateProjectSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params;
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid project ID.');
      }
      const project = await ProjectModel.findOneAndUpdate(
        { _id: id, ownerId: req.user!.sub },
        { $set: { ...req.body, lastOpenedAt: new Date() } },
        { new: true },
      );
      if (!project) {
        throw new AppError(404, 'NOT_FOUND', 'Project not found.');
      }
      res.json({ project: toProjectDTO(project) });
    } catch (error) {
      next(error);
    }
  },
);

projectsRouter.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid project ID.');
    }
    const project = await ProjectModel.findOneAndDelete({ _id: id, ownerId: req.user!.sub });
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found.');
    }
    await ProjectSettingsModel.deleteOne({ projectId: project._id });
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
