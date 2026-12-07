import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { optionalAuth, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { generateGroundedChatReply, generateOperationalInsights } from '../../services/aiAssistant.service.js';

const router = Router();

const historyItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().trim().min(1).max(8000),
});

const optionalContextString = (maxLen) => z.string().trim().max(maxLen).nullish().transform((v) => v || undefined);

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a question or message.').max(1500),
  language: z.enum(['auto', 'en', 'te', 'hi']).optional().default('auto'),
  history: z.array(historyItemSchema).max(20).optional().default([]),
  context: z.object({
    from: optionalContextString(120),
    to: optionalContextString(120),
    busId: optionalContextString(80),
    routeCode: optionalContextString(40),
    stopCode: optionalContextString(40),
    lastIntent: optionalContextString(60),
    busType: optionalContextString(60),
    role: optionalContextString(40),
    language: optionalContextString(20),
  }).strip().optional(),
});

router.post(
  '/chat',
  optionalAuth,
  rateLimit({ windowMs: 60_000, max: 30 }),
  validateBody(chatSchema),
  asyncHandler(async (request, response) => {
    const { message, language, history, context } = request.validatedBody;
    const role = request.user?.role ?? context?.role ?? 'passenger';
    const data = await generateGroundedChatReply({
      message,
      language,
      history,
      context: { ...context, role },
    });
    response.json({ status: 'ok', data });
  }),
);

router.get(
  '/insights',
  requireAuth,
  requireRoles('intelligence', 'admin'),
  asyncHandler(async (request, response) => {
    const depotId = request.query.depotId ? String(request.query.depotId).trim().slice(0, 60) : undefined;
    const days = request.query.days ? Number(request.query.days) : undefined;
    const data = await generateOperationalInsights({ depotId, days });
    response.json({ status: 'ok', data });
  }),
);

export default router;
