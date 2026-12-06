import { Router } from 'express';
import type { Pool } from 'pg';

import { listCategories } from '../repositories/categories';

/**
 * 카테고리 조회(03-api §4). 쓰기는 `/api/admin/categories`에서 한다.
 * FR-CAT-01: 누구나 본다. 권한 판정이 없어서 `loadActor`만 거치면 된다.
 */
export function categoriesRouter(pool: Pool): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.status(200).json(await listCategories(pool));
  });

  return router;
}
