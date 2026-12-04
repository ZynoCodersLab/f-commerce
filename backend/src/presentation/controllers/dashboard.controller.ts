import { Request, Response, Router } from 'express';
import { DashboardErrorCode } from '@f-commerce/contracts';
import { DashboardService } from '../../application/services/dashboard.service.js';
import { hasPostgresCode } from '../../application/services/database-errors.js';
import { DrizzleDashboardRepository } from '../../infrastructure/database/drizzle/repositories/dashboard.repository.js';
import { requireAuth, requireBusinessRole } from '../middlewares/auth.middleware.js';
import { sendOrderError } from './order.controller.js';

const ALLOWED_ROLES: ('OWNER' | 'STAFF')[] = ['OWNER', 'STAFF'];
const PG_QUERY_CANCELED = '57014';

export function createDashboardRouter(
  service: DashboardService = new DashboardService(new DrizzleDashboardRepository()),
): Router {
  const router = Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.use(requireAuth);

  router.get('/', requireBusinessRole(ALLOWED_ROLES), async (req: Request, res: Response) => {
    try {
      const data = await service.getDashboard(req.query);
      res.status(200).json({
        success: true,
        data,
        message: 'Dashboard retrieved',
      });
    } catch (error) {
      if (hasPostgresCode(error, PG_QUERY_CANCELED)) {
        res.status(503).json({
          error: DashboardErrorCode.DASHBOARD_TIMEOUT,
          message: 'Dashboard took too long to load. Please try again.',
        });
        return;
      }
      sendOrderError(res, error);
    }
  });

  return router;
}

export const dashboardRouter = createDashboardRouter();
