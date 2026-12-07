import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middleware/auth.js';

const router = Router();

router.get('/status', (request, response) => response.json({ status: 'ok', data: request.app.locals.gpsSimulation.status(), notice: 'GPS positions are simulated demonstration data.' }));
router.post('/start', requireAuth, requireRoles('admin'), (request, response) => {
  request.app.locals.gpsSimulation.start();
  response.json({ status: 'ok', data: request.app.locals.gpsSimulation.status(), gpsSource: 'simulated' });
});
router.post('/stop', requireAuth, requireRoles('admin'), (request, response) => {
  request.app.locals.gpsSimulation.stop();
  response.json({ status: 'ok', data: request.app.locals.gpsSimulation.status(), gpsSource: 'simulated' });
});

export default router;
