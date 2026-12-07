import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody, validateIdParam } from '../../middleware/validate.js';
import { createRecord, getRecord, listRecords, updateRecord } from '../../services/repository.js';
import { emitToRecipient, notifyDemoDataChanged } from '../../services/realtime.service.js';
import { notificationBroadcastSchema } from '../resources/resource.schemas.js';

const router = Router();

function getUserIds(user) {
  return new Set([user?.sub, user?.profileId].filter(Boolean).map(String));
}

function isNotificationVisible(notification, user) {
  const roleMatch = notification.recipientRole === 'all' || notification.recipientRole === user?.role;
  if (!roleMatch) return false;
  if (!notification.recipientId) return true;
  return getUserIds(user).has(String(notification.recipientId));
}

router.get('/', requireAuth, asyncHandler(async (request, response) => {
  const all = await listRecords('notifications', {}, { sort: { createdAt: -1 }, limit: 100 });
  const userIds = getUserIds(request.user);

  const visible = all
    .filter((item) => isNotificationVisible(item, request.user))
    .map((item) => ({
      ...item,
      read: (item.readBy ?? []).some((id) => userIds.has(String(id))),
    }));

  response.json({
    status: 'ok',
    data: visible,
    count: visible.length,
    unreadCount: visible.filter((item) => !item.read).length,
  });
}));

router.patch('/:id/read', requireAuth, validateIdParam(), asyncHandler(async (request, response) => {
  const notification = await getRecord('notifications', request.params.id);
  if (!notification || !isNotificationVisible(notification, request.user)) {
    return response.status(404).json({ status: 'error', message: 'Notification not found.' });
  }
  const userKey = String(request.user?.profileId || request.user?.sub);
  const readBy = [...new Set([...(notification.readBy ?? []), userKey])];
  const updated = await updateRecord('notifications', notification._id, { readBy });
  response.json({ status: 'ok', data: { ...updated, read: true } });
}));

router.post('/broadcast', requireAuth, requireRoles('admin'), validateBody(notificationBroadcastSchema), asyncHandler(async (request, response) => {
  const record = await createRecord('notifications', {
    ...request.validatedBody,
    readBy: [],
    createdBy: request.user.sub,
  });
  emitToRecipient(
    request,
    { role: record.recipientRole, recipientId: record.recipientId },
    'notification:new',
    record,
  );
  notifyDemoDataChanged(request, 'notifications');
  response.status(201).json({ status: 'ok', data: record });
}));

export default router;
