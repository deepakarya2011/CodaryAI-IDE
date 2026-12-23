import { Router } from 'express';
import mongoose from 'mongoose';
import {
  AIProviderError,
  getProviderAdapter,
  resolveModelInfo,
  scrubSecrets,
  type AIChatMessage,
} from '@nexus/ai-core';
import {
  AI_PROVIDER_CATALOG,
  chatStreamRequestSchema,
  createAIProviderSchema,
  createConversationSchema,
  updateAIProviderSchema,
  updateConversationSchema,
  type AIProviderSummary,
  type ChatMessageDTO,
  type ConversationDTO,
} from '@nexus/shared';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/dbGuard.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { AIProviderModel, type IAIProvider } from '../models/AIProvider.js';
import { ConversationModel, type IConversation } from '../models/Conversation.js';
import { MessageModel, type IMessage } from '../models/Message.js';
import { ProjectModel } from '../models/Project.js';
import { UsageMetricModel } from '../models/UsageMetric.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';

export const aiRouter = Router();

function toProviderSummary(doc: IAIProvider, hasEncryptedKey?: boolean): AIProviderSummary {
  const hasApiKey =
    hasEncryptedKey !== undefined ? hasEncryptedKey : Boolean(doc.encryptedApiKey);
  return {
    id: doc._id.toString(),
    name: doc.name,
    type: doc.type,
    baseUrl: doc.baseUrl,
    enabled: doc.enabled,
    isDefault: doc.isDefault,
    hasApiKey,
    defaultModel: doc.defaultModel,
    models: doc.models,
    modelCatalog: doc.models.map((m) => resolveModelInfo(doc.type, m)),
    lastTestedAt: doc.lastTestedAt?.toISOString(),
    lastTestStatus: doc.lastTestStatus,
    lastError: doc.lastError ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toConversationDTO(doc: IConversation): ConversationDTO {
  return {
    id: doc._id.toString(),
    projectId: doc.projectId.toString(),
    title: doc.title,
    providerId: doc.providerId ? doc.providerId.toString() : null,
    modelName: doc.modelName ?? null,
    archived: doc.archived,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toMessageDTO(doc: IMessage): ChatMessageDTO {
  return {
    id: doc._id.toString(),
    conversationId: doc.conversationId.toString(),
    role: doc.role,
    content: doc.content,
    providerId: doc.providerId ? doc.providerId.toString() : null,
    model: doc.modelName ?? null,
    attachments: doc.attachments?.map((a) => ({ path: a.path, label: a.label })),
    tokenUsage: doc.tokenUsage,
    createdAt: doc.createdAt.toISOString(),
  };
}

function getDecryptedKey(provider: IAIProvider): string | undefined {
  if (!provider.encryptedApiKey) return undefined;
  try {
    return decryptSecret(provider.encryptedApiKey);
  } catch {
    throw new AppError(
      500,
      'DECRYPTION_FAILED',
      'Stored API key could not be decrypted. Verify ENCRYPTION_KEY in .env.',
    );
  }
}

// Public provider catalog (no secrets, no DB required)
aiRouter.get('/providers/catalog', (_req, res) => {
  res.json({ catalog: AI_PROVIDER_CATALOG });
});

aiRouter.use(requireAuth, requireDatabase);

// ============================================================
// BYOK Provider Management
// ============================================================

aiRouter.get('/providers', async (req: AuthenticatedRequest, res, next) => {
  try {
    const ownerId = req.user!.sub;
    const docs = await AIProviderModel.find({ ownerId })
      .select('+encryptedApiKey')
      .sort({ isDefault: -1, createdAt: 1 });

    // Never return encryptedApiKey or plaintext key — only boolean hasApiKey
    const providers = docs.map((d) => toProviderSummary(d, Boolean(d.encryptedApiKey)));
    res.json({ providers });
  } catch (error) {
    next(error);
  }
});

aiRouter.post(
  '/providers',
  validateBody(createAIProviderSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerId = req.user!.sub;
      const input = req.body;

      if (input.isDefault) {
        await AIProviderModel.updateMany({ ownerId }, { $set: { isDefault: false } });
      }

      const encryptedApiKey = input.apiKey ? encryptSecret(input.apiKey) : undefined;
      const created = await AIProviderModel.create({
        ownerId,
        name: input.name,
        type: input.type,
        baseUrl: input.baseUrl || undefined,
        encryptedApiKey,
        enabled: input.enabled,
        isDefault: input.isDefault,
        defaultModel: input.defaultModel || undefined,
        models: input.models ?? [],
      });

      res.status(201).json({
        provider: toProviderSummary(created, Boolean(encryptedApiKey)),
      });
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.patch(
  '/providers/:id',
  validateBody(updateAIProviderSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params;
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid provider ID.');
      }

      const ownerId = req.user!.sub;
      const doc = await AIProviderModel.findOne({ _id: id, ownerId }).select('+encryptedApiKey');
      if (!doc) {
        throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
      }

      const input = req.body;
      if (input.isDefault === true) {
        await AIProviderModel.updateMany({ ownerId, _id: { $ne: doc._id } }, { $set: { isDefault: false } });
        doc.isDefault = true;
      } else if (input.isDefault === false) {
        doc.isDefault = false;
      }

      if (input.name !== undefined) doc.name = input.name;
      if (input.baseUrl !== undefined) doc.baseUrl = input.baseUrl || undefined;
      if (input.enabled !== undefined) doc.enabled = input.enabled;
      if (input.defaultModel !== undefined) doc.defaultModel = input.defaultModel || undefined;
      if (input.models !== undefined) doc.models = input.models;

      if (input.clearApiKey) {
        doc.encryptedApiKey = undefined;
      } else if (input.apiKey && input.apiKey.trim()) {
        doc.encryptedApiKey = encryptSecret(input.apiKey.trim());
      }

      await doc.save();
      res.json({ provider: toProviderSummary(doc, Boolean(doc.encryptedApiKey)) });
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.delete('/providers/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid provider ID.');
    }
    const deleted = await AIProviderModel.findOneAndDelete({ _id: id, ownerId: req.user!.sub });
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
    }
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/providers/:id/test', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid provider ID.');
    }

    const doc = await AIProviderModel.findOne({ _id: id, ownerId: req.user!.sub }).select(
      '+encryptedApiKey',
    );
    if (!doc) {
      throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
    }

    const adapter = getProviderAdapter(doc.type);
    const apiKey = getDecryptedKey(doc);

    try {
      const result = await adapter.testConnection({
        type: doc.type,
        name: doc.name,
        baseUrl: doc.baseUrl,
        apiKey,
      });

      doc.lastTestedAt = new Date();
      doc.lastTestStatus = 'connected';
      doc.lastError = null;
      await doc.save();

      await UsageMetricModel.create({
        ownerId: doc.ownerId,
        providerId: doc._id,
        modelName: doc.defaultModel || 'test',
        operation: 'test',
        latencyMs: result.latencyMs,
        success: true,
      });

      res.json({ result, provider: toProviderSummary(doc, Boolean(doc.encryptedApiKey)) });
    } catch (err) {
      const message =
        err instanceof AIProviderError
          ? err.message
          : scrubSecrets((err as Error)?.message || 'Connection test failed.');

      doc.lastTestedAt = new Date();
      doc.lastTestStatus = 'error';
      doc.lastError = message;
      await doc.save();

      res.status(err instanceof AIProviderError ? err.statusCode : 502).json({
        error: {
          code: err instanceof AIProviderError ? err.code : 'CONNECTION_FAILED',
          message,
        },
        provider: toProviderSummary(doc, Boolean(doc.encryptedApiKey)),
      });
    }
  } catch (error) {
    next(error);
  }
});

aiRouter.post('/providers/:id/models/refresh', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid provider ID.');
    }

    const doc = await AIProviderModel.findOne({ _id: id, ownerId: req.user!.sub }).select(
      '+encryptedApiKey',
    );
    if (!doc) {
      throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
    }

    const adapter = getProviderAdapter(doc.type);
    const apiKey = getDecryptedKey(doc);
    const models = await adapter.listModels({
      type: doc.type,
      name: doc.name,
      baseUrl: doc.baseUrl,
      apiKey,
    });

    doc.models = models.map((m) => m.id);
    if (!doc.defaultModel && doc.models.length > 0) {
      doc.defaultModel = doc.models[0];
    }
    doc.lastTestedAt = new Date();
    doc.lastTestStatus = 'connected';
    doc.lastError = null;
    await doc.save();

    res.json({
      models,
      provider: toProviderSummary(doc, Boolean(doc.encryptedApiKey)),
    });
  } catch (error) {
    if (error instanceof AIProviderError) {
      next(new AppError(error.statusCode, error.code, error.message));
      return;
    }
    next(error);
  }
});

// ============================================================
// Conversations
// ============================================================

aiRouter.get('/conversations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const filter: Record<string, unknown> = { ownerId: req.user!.sub, archived: false };
    if (typeof req.query.projectId === 'string' && mongoose.isValidObjectId(req.query.projectId)) {
      filter.projectId = req.query.projectId;
    }
    const docs = await ConversationModel.find(filter).sort({ updatedAt: -1 }).limit(100);
    res.json({ conversations: docs.map(toConversationDTO) });
  } catch (error) {
    next(error);
  }
});

aiRouter.post(
  '/conversations',
  validateBody(createConversationSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const ownerId = req.user!.sub;
      const { projectId, title, providerId, modelName } = req.body;

      let resolvedProjectId: mongoose.Types.ObjectId;
      if (projectId && mongoose.isValidObjectId(projectId)) {
        resolvedProjectId = new mongoose.Types.ObjectId(projectId);
      } else {
        const firstProject = await ProjectModel.findOne({ ownerId }).sort({ lastOpenedAt: -1 });
        resolvedProjectId = firstProject ? firstProject._id : new mongoose.Types.ObjectId();
      }

      const conv = await ConversationModel.create({
        ownerId,
        projectId: resolvedProjectId,
        title,
        providerId: providerId && mongoose.isValidObjectId(providerId) ? providerId : null,
        modelName: modelName ?? undefined,
      });

      res.status(201).json({ conversation: toConversationDTO(conv) });
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.patch(
  '/conversations/:id',
  validateBody(updateConversationSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params;
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid conversation ID.');
      }
      const update: Record<string, unknown> = {};
      if (req.body.title !== undefined) update.title = req.body.title;
      if (req.body.archived !== undefined) update.archived = req.body.archived;
      if (req.body.modelName !== undefined) update.modelName = req.body.modelName;
      if (req.body.providerId !== undefined) {
        update.providerId =
          req.body.providerId && mongoose.isValidObjectId(req.body.providerId)
            ? req.body.providerId
            : null;
      }

      const conv = await ConversationModel.findOneAndUpdate(
        { _id: id, ownerId: req.user!.sub },
        { $set: update },
        { new: true },
      );
      if (!conv) {
        throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
      }
      res.json({ conversation: toConversationDTO(conv) });
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.delete('/conversations/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid conversation ID.');
    }
    const conv = await ConversationModel.findOneAndDelete({ _id: id, ownerId: req.user!.sub });
    if (!conv) {
      throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    }
    await MessageModel.deleteMany({ conversationId: conv._id, ownerId: req.user!.sub });
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

aiRouter.get('/conversations/:id/messages', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid conversation ID.');
    }
    const conv = await ConversationModel.findOne({ _id: id, ownerId: req.user!.sub });
    if (!conv) {
      throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    }
    const messages = await MessageModel.find({ conversationId: conv._id }).sort({ createdAt: 1 });
    res.json({ messages: messages.map(toMessageDTO) });
  } catch (error) {
    next(error);
  }
});

// ============================================================
// Streaming AI Chat (SSE with AbortController cancellation)
// ============================================================

aiRouter.post(
  '/chat/stream',
  validateBody(chatStreamRequestSchema),
  async (req: AuthenticatedRequest, res, next) => {
    const ownerId = req.user!.sub;
    const input = req.body;

    if (!mongoose.isValidObjectId(input.conversationId) || !mongoose.isValidObjectId(input.providerId)) {
      next(new AppError(400, 'INVALID_ID', 'Invalid conversationId or providerId.'));
      return;
    }

    const conversation = await ConversationModel.findOne({
      _id: input.conversationId,
      ownerId,
    });
    if (!conversation) {
      next(new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.'));
      return;
    }

    const provider = await AIProviderModel.findOne({
      _id: input.providerId,
      ownerId,
    }).select('+encryptedApiKey');
    if (!provider || !provider.enabled) {
      next(new AppError(404, 'PROVIDER_UNAVAILABLE', 'AI provider not found or disabled.'));
      return;
    }

    const apiKey = getDecryptedKey(provider);

    // Handle edit-and-resend or regenerate by truncating trailing messages cleanly
    if (input.editMessageId && mongoose.isValidObjectId(input.editMessageId)) {
      const target = await MessageModel.findOne({
        _id: input.editMessageId,
        conversationId: conversation._id,
        ownerId,
      });
      if (target) {
        await MessageModel.deleteMany({
          conversationId: conversation._id,
          createdAt: { $gte: target.createdAt },
        });
      }
    } else if (input.regenerate) {
      const lastMsg = await MessageModel.findOne({
        conversationId: conversation._id,
        ownerId,
      }).sort({ createdAt: -1 });
      if (lastMsg && lastMsg.role === 'assistant') {
        await MessageModel.deleteOne({ _id: lastMsg._id });
      }
    }

    // Persist user message (skip duplicate if regenerating an existing prompt)
    let userMsgDoc: IMessage | null = null;
    if (!input.regenerate) {
      userMsgDoc = await MessageModel.create({
        ownerId,
        conversationId: conversation._id,
        role: 'user',
        content: input.message,
        providerId: provider._id,
        modelName: input.model,
        attachments: input.attachments?.map((a: { path: string; label?: string }) => ({
          path: a.path,
          label: a.label,
        })),
      });
    }

    // Persist chosen provider/model on conversation & auto-title first message
    conversation.providerId = provider._id;
    conversation.modelName = input.model;
    if (conversation.title === 'New Conversation' && !input.regenerate) {
      conversation.title = input.message.slice(0, 60).trim() || 'New Conversation';
    }
    await conversation.save();

    // Build context-enriched message list
    const historyDocs = await MessageModel.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 })
      .limit(40);

    const contextBlocks = (input.attachments ?? [])
      .filter((a: { content?: string }) => Boolean(a.content))
      .map(
        (a: { path: string; language?: string; content?: string }) =>
          `### Attached File: ${a.path}\n\`\`\`${a.language ?? ''}\n${a.content}\n\`\`\``,
      )
      .join('\n\n');

    const chatMessages: AIChatMessage[] = [
      {
        role: 'system',
        content:
          'You are the AI assistant inside Project Nexus (CodAryAI IDE). Provide accurate, concise, well-formatted engineering guidance using Markdown code blocks.',
      },
      ...historyDocs.map((m) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.content,
      })),
    ];

    if (contextBlocks && chatMessages.length > 1) {
      const lastIndex = chatMessages.length - 1;
      if (chatMessages[lastIndex].role === 'user') {
        chatMessages[lastIndex] = {
          ...chatMessages[lastIndex],
          content: `${contextBlocks}\n\n---\n\n${chatMessages[lastIndex].content}`,
        };
      }
    }

    // Set up Server-Sent Events stream
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const abortController = new AbortController();
    const onClose = () => abortController.abort();
    req.on('close', onClose);

    if (userMsgDoc) {
      writeEvent('user_message', toMessageDTO(userMsgDoc));
    }

    const startTime = Date.now();
    let fullText = '';
    let tokenUsage: { promptTokens?: number; completionTokens?: number } | undefined;

    try {
      const adapter = getProviderAdapter(provider.type);
      for await (const chunk of adapter.streamMessage(
        {
          type: provider.type,
          name: provider.name,
          baseUrl: provider.baseUrl,
          apiKey,
        },
        {
          model: input.model,
          messages: chatMessages,
          signal: abortController.signal,
        },
      )) {
        if (abortController.signal.aborted) break;
        if (chunk.type === 'delta' && chunk.text) {
          fullText += chunk.text;
          writeEvent('delta', { text: chunk.text });
        } else if (chunk.type === 'usage' && chunk.usage) {
          tokenUsage = {
            promptTokens: chunk.usage.promptTokens,
            completionTokens: chunk.usage.completionTokens,
          };
        }
      }

      if (fullText.trim()) {
        const assistantDoc = await MessageModel.create({
          ownerId,
          conversationId: conversation._id,
          role: 'assistant',
          content: fullText,
          providerId: provider._id,
          modelName: input.model,
          tokenUsage,
        });

        await UsageMetricModel.create({
          ownerId,
          projectId: conversation.projectId,
          providerId: provider._id,
          modelName: input.model,
          operation: 'chat',
          promptTokens: tokenUsage?.promptTokens ?? 0,
          completionTokens: tokenUsage?.completionTokens ?? 0,
          totalTokens: (tokenUsage?.promptTokens ?? 0) + (tokenUsage?.completionTokens ?? 0),
          latencyMs: Date.now() - startTime,
          success: true,
        });

        writeEvent('done', {
          message: toMessageDTO(assistantDoc),
          aborted: abortController.signal.aborted,
        });
      } else {
        writeEvent('done', { message: null, aborted: abortController.signal.aborted });
      }
    } catch (err) {
      const safeMessage =
        err instanceof AIProviderError
          ? err.message
          : scrubSecrets((err as Error)?.message || 'Streaming failed.');
      writeEvent('error', {
        code: err instanceof AIProviderError ? err.code : 'STREAM_ERROR',
        message: safeMessage,
        partial: Boolean(fullText.trim()),
      });
    } finally {
      req.off('close', onClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  },
);
