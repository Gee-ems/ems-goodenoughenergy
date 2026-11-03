import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getSiteBess, setMockPrisma } from '../../src/controllers/bess.controller';
import { authorizationService } from '../../src/services/authorization.service';

describe('BESS Asset Discovery & Pagination Contracts (getSiteBess)', () => {
  let mockPrisma: any;
  const siteId = 'site-multi-11';
  const clientId = 'client-1';

  // Helper to generate N mock BESS assets
  const generateMockAssets = (count: number, targetSiteId = siteId) => {
    return Array.from({ length: count }, (_, i) => ({
      id: `bess-asset-${String(i + 1).padStart(2, '0')}`,
      name: `BESS Container ${i + 1}`,
      assetIdentifier: `BC-${i + 1}`,
      siteId: targetSiteId,
      createdAt: new Date(Date.now() - i * 1000), // descending order by time
    }));
  };

  const createMockReq = (params: any = { siteId }, query: any = {}, user: any = { id: 'user-1', role: 'CLIENT' }) => ({
    params,
    query,
    user,
  } as any);

  const createMockRes = () => {
    let statusCode = 200;
    let jsonBody: any = null;
    const res: any = {
      status: vi.fn((code: number) => {
        statusCode = code;
        return res;
      }),
      json: vi.fn((body: any) => {
        jsonBody = body;
        return res;
      }),
      getStatusCode: () => statusCode,
      getBody: () => jsonBody,
    };
    return res;
  };

  beforeEach(() => {
    vi.restoreAllMocks();

    // Default authorization: allow access
    vi.spyOn(authorizationService, 'canAccessClient').mockResolvedValue(true);
  });

  describe('Mode A: Unpaginated Asset Discovery (No page or limit query parameters)', () => {
    it('1. returns all 11 configured BESS assets when page and limit are omitted', async () => {
      const all11Assets = generateMockAssets(11);

      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            // Verify skip and take were NOT passed to Prisma
            expect(args.skip).toBeUndefined();
            expect(args.take).toBeUndefined();
            return all11Assets;
          }),
          count: vi.fn().mockResolvedValue(11),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, {}); // Empty query
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.assets).toHaveLength(11);
      expect(body.assets[0].name).toBe('BESS Container 1');
      expect(body.assets[10].name).toBe('BESS Container 11');
      expect(body.pagination).toEqual({
        page: 1,
        limit: 11,
        total: 11,
        totalPages: 1,
      });
    });

    it('2. returns all assets for a larger dataset (e.g. 25 assets) without imposing an arbitrary cap', async () => {
      const all25Assets = generateMockAssets(25);

      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            expect(args.skip).toBeUndefined();
            expect(args.take).toBeUndefined();
            return all25Assets;
          }),
          count: vi.fn().mockResolvedValue(25),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, {});
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.assets).toHaveLength(25);
      expect(body.pagination).toEqual({
        page: 1,
        limit: 25,
        total: 25,
        totalPages: 1,
      });
    });

    it('3. single-BESS site returns exactly one asset with valid pagination metadata', async () => {
      const singleAsset = generateMockAssets(1);

      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            expect(args.skip).toBeUndefined();
            expect(args.take).toBeUndefined();
            return singleAsset;
          }),
          count: vi.fn().mockResolvedValue(1),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, {});
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.assets).toHaveLength(1);
      expect(body.pagination).toEqual({
        page: 1,
        limit: 1,
        total: 1,
        totalPages: 1,
      });
    });

    it('4. empty site returns zero assets with valid pagination metadata', async () => {
      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockResolvedValue([]),
          count: vi.fn().mockResolvedValue(0),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, {});
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.assets).toHaveLength(0);
      expect(body.pagination).toEqual({
        page: 1,
        limit: 0,
        total: 0,
        totalPages: 0,
      });
    });
  });

  describe('Mode B: Explicitly Paginated Requests (Admin CRUD & Table Pagination)', () => {
    it('5. returns only the first 10 assets when page=1&limit=10 are explicitly supplied', async () => {
      const all11Assets = generateMockAssets(11);
      const page1Assets = all11Assets.slice(0, 10);

      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            expect(args.skip).toBe(0);
            expect(args.take).toBe(10);
            return page1Assets;
          }),
          count: vi.fn().mockResolvedValue(11),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, { page: '1', limit: '10' });
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.assets).toHaveLength(10);
      expect(body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 11,
        totalPages: 2,
      });
    });

    it('6. returns page 2 with the remaining asset when page=2&limit=10 are supplied', async () => {
      const all11Assets = generateMockAssets(11);
      const page2Assets = all11Assets.slice(10, 11);

      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            expect(args.skip).toBe(10);
            expect(args.take).toBe(10);
            return page2Assets;
          }),
          count: vi.fn().mockResolvedValue(11),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, { page: '2', limit: '10' });
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.assets).toHaveLength(1);
      expect(body.assets[0].name).toBe('BESS Container 11');
      expect(body.pagination).toEqual({
        page: 2,
        limit: 10,
        total: 11,
        totalPages: 2,
      });
    });

    it('7. caps paginated requests at 100 maximum page size', async () => {
      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            expect(args.take).toBe(100); // Capped at 100
            return [];
          }),
          count: vi.fn().mockResolvedValue(150),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, { page: '1', limit: '200' });
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.pagination.limit).toBe(100);
      expect(body.pagination.totalPages).toBe(2);
    });

    it('8. preserves established contract for malformed or partial pagination parameters without falling into unpaginated discovery', async () => {
      mockPrisma = {
        bESSAsset: {
          findMany: vi.fn().mockImplementation(async (args: any) => {
            // Must remain paginated with default limit 10
            expect(args.skip).toBe(0);
            expect(args.take).toBe(10);
            return [];
          }),
          count: vi.fn().mockResolvedValue(11),
        },
        siteResolver: vi.fn().mockResolvedValue(clientId),
      };
      setMockPrisma(mockPrisma);

      // limit=0 supplied
      const req = createMockReq({ siteId }, { limit: '0' });
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 11,
        totalPages: 2,
      });
    });
  });

  describe('Security & Authorization Guards', () => {
    it('9. blocks request with 404 if site cannot be resolved to a client', async () => {
      mockPrisma = {
        bESSAsset: { findMany: vi.fn(), count: vi.fn() },
        siteResolver: vi.fn().mockResolvedValue(null), // Site not found
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId: 'non-existent' }, {});
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(404);
      expect(res.getBody()).toEqual({
        success: false,
        message: 'Site not found',
      });
      expect(mockPrisma.bESSAsset.findMany).not.toHaveBeenCalled();
    });

    it('10. blocks request with 403 Forbidden if user is not authorized for client', async () => {
      vi.spyOn(authorizationService, 'canAccessClient').mockResolvedValue(false);

      mockPrisma = {
        bESSAsset: { findMany: vi.fn(), count: vi.fn() },
        siteResolver: vi.fn().mockResolvedValue('other-client'),
      };
      setMockPrisma(mockPrisma);

      const req = createMockReq({ siteId }, {}, { id: 'unauthorized-user', role: 'CLIENT' });
      const res = createMockRes();

      await getSiteBess(req, res);

      expect(res.getStatusCode()).toBe(403);
      expect(res.getBody()).toEqual({
        success: false,
        message: 'Forbidden: Access to site denied',
      });
      expect(mockPrisma.bESSAsset.findMany).not.toHaveBeenCalled();
    });
  });
});

