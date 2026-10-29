import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getClientUsers,
  createClientUser,
  resetUserPassword,
  updateClientUser,
  deleteClientUser,
  setMockPrisma
} from '../../src/controllers/user.controller';
import { userService } from '../../../frontend/src/features/users/user.service';

describe('Client User Management: Edit, Delete, Security Guards & Service Contracts', () => {
  let mockPrisma: any;

  beforeEach(() => {
    vi.restoreAllMocks();

    mockPrisma = {
      client: {
        findUnique: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      userClientAccess: {
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
    };

    setMockPrisma(mockPrisma);
  });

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

  describe('1. updateClientUser Controller', () => {
    it('successfully updates a client user name and returns safe payload without passwordHash', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1', name: 'Acme Corp' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'user-1', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Jane Original',
        email: 'jane@example.com',
        role: 'CLIENT',
        passwordHash: '$2a$10$supersecretpasswordhash',
        forcePasswordChange: false,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'user-1',
        name: 'Jane Updated',
        email: 'jane@example.com',
        role: 'CLIENT',
        forcePasswordChange: false,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-02-01'),
      });

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-1' },
        body: { name: '  Jane Updated  ' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(200);
      const body = res.getBody();
      expect(body.success).toBe(true);
      expect(body.user.name).toBe('Jane Updated');
      expect(body.user.passwordHash).toBeUndefined();
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { name: 'Jane Updated' },
        select: expect.objectContaining({
          id: true,
          name: true,
          email: true,
          role: true,
          forcePasswordChange: true,
        }),
      });
    });

    it('rejects update if client does not exist', async () => {
      mockPrisma.client.findUnique.mockResolvedValue(null);

      const req: any = {
        params: { clientId: 'missing-client', userId: 'user-1' },
        body: { name: 'New Name' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(404);
      expect(res.getBody().message).toBe('Client not found');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('enforces tenant boundary: rejects update if user belongs to another client', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      // access check fails because user-1 belongs to client-2, not client-1
      mockPrisma.userClientAccess.findFirst.mockResolvedValue(null);

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-other-client' },
        body: { name: 'Hacked Name' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(404);
      expect(res.getBody().message).toBe('User not found for this client');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects update if target user does not exist in user table', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'ghost-user', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const req: any = {
        params: { clientId: 'client-1', userId: 'ghost-user' },
        body: { name: 'Ghost Name' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(404);
      expect(res.getBody().message).toBe('User not found');
    });

    it('protects administrator accounts: rejects editing an ADMIN user', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'admin-target', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'admin-target',
        name: 'Super Admin',
        email: 'admin@local',
        role: 'ADMIN',
      });

      const req: any = {
        params: { clientId: 'client-1', userId: 'admin-target' },
        body: { name: 'Modified Admin' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(403);
      expect(res.getBody().message).toContain('Administrator accounts cannot be modified');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('validates name: rejects empty or whitespace-only name', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'user-1', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Valid Name',
        email: 'user@local',
        role: 'CLIENT',
      });

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-1' },
        body: { name: '    ' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(400);
      expect(res.getBody().message).toBe('Name is required and cannot be empty');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('handles database errors gracefully with 500', async () => {
      mockPrisma.client.findUnique.mockRejectedValue(new Error('DB connection failed'));

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-1' },
        body: { name: 'Valid Name' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await updateClientUser(req, res);

      expect(res.getStatusCode()).toBe(500);
      expect(res.getBody().message).toBe('Internal server error');
    });
  });

  describe('2. deleteClientUser Controller', () => {
    it('successfully hard-deletes client user when valid and belongs to client', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'user-to-delete', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-to-delete',
        name: 'Departed User',
        email: 'departed@example.com',
        role: 'CLIENT',
      });
      mockPrisma.user.delete.mockResolvedValue({ id: 'user-to-delete' });

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-to-delete' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await deleteClientUser(req, res);

      expect(res.getStatusCode()).toBe(200);
      expect(res.getBody().success).toBe(true);
      expect(mockPrisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'user-to-delete' },
      });
    });

    it('rejects deletion if client does not exist', async () => {
      mockPrisma.client.findUnique.mockResolvedValue(null);

      const req: any = {
        params: { clientId: 'missing-client', userId: 'user-1' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await deleteClientUser(req, res);

      expect(res.getStatusCode()).toBe(404);
      expect(res.getBody().message).toBe('Client not found');
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
    });

    it('enforces tenant boundary: rejects deletion if user belongs to another client', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue(null);

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-other-client' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await deleteClientUser(req, res);

      expect(res.getStatusCode()).toBe(404);
      expect(res.getBody().message).toBe('User not found for this client');
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
    });

    it('protects administrator accounts: rejects deleting an ADMIN user', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'admin-target', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'admin-target',
        name: 'Lead Admin',
        role: 'ADMIN',
      });

      const req: any = {
        params: { clientId: 'client-1', userId: 'admin-target' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await deleteClientUser(req, res);

      expect(res.getStatusCode()).toBe(403);
      expect(res.getBody().message).toContain('Administrator accounts cannot be deleted');
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
    });

    it('protects self-deletion: rejects deleting the currently authenticated admin account', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'admin-1', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'admin-1',
        name: 'Current Admin',
        role: 'CLIENT', // even if mismatched role, self-deletion guard triggers
      });

      const req: any = {
        params: { clientId: 'client-1', userId: 'admin-1' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await deleteClientUser(req, res);

      expect(res.getStatusCode()).toBe(400);
      expect(res.getBody().message).toBe('Cannot delete your own account');
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
    });

    it('handles database deletion failure with 500', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.userClientAccess.findFirst.mockResolvedValue({ userId: 'user-1', clientId: 'client-1' });
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1', role: 'CLIENT' });
      mockPrisma.user.delete.mockRejectedValue(new Error('Foreign key constraint error'));

      const req: any = {
        params: { clientId: 'client-1', userId: 'user-1' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await deleteClientUser(req, res);

      expect(res.getStatusCode()).toBe(500);
      expect(res.getBody().message).toBe('Internal server error');
    });
  });

  describe('3. Frontend userService Serialization & Error Handling', () => {
    it('userService.updateClientUser sends PATCH request with trimmed name', async () => {
      let capturedUrl = '';
      let capturedMethod = '';
      let capturedBody: any = null;

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        capturedUrl = url as string;
        capturedMethod = init?.method as string;
        capturedBody = JSON.parse(init?.body as string);
        return new Response(
          JSON.stringify({
            success: true,
            user: { id: 'u-1', name: 'Trimmed Name', email: 'u1@example.com', role: 'CLIENT' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await userService.updateClientUser('client-abc', 'u-1', {
        name: '  Trimmed Name  ',
      });

      expect(capturedUrl).toContain('/api/clients/client-abc/users/u-1');
      expect(capturedMethod).toBe('PATCH');
      expect(capturedBody).toEqual({ name: 'Trimmed Name' });
      expect(result.success).toBe(true);
      expect(result.user.name).toBe('Trimmed Name');
    });

    it('userService.updateClientUser propagates server error message on failure', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(
          JSON.stringify({ success: false, message: 'User not found for this client' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await expect(
        userService.updateClientUser('client-abc', 'u-missing', { name: 'Test' })
      ).rejects.toThrow('User not found for this client');
    });

    it('userService.deleteClientUser sends DELETE request to client-user endpoint', async () => {
      let capturedUrl = '';
      let capturedMethod = '';

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        capturedUrl = url as string;
        capturedMethod = init?.method as string;
        return new Response(
          JSON.stringify({ success: true, message: 'Client user deleted successfully' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await userService.deleteClientUser('client-xyz', 'u-99');

      expect(capturedUrl).toContain('/api/clients/client-xyz/users/u-99');
      expect(capturedMethod).toBe('DELETE');
      expect(result.success).toBe(true);
      expect(result.message).toBe('Client user deleted successfully');
    });

    it('userService.deleteClientUser handles 403 Forbidden with message', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(
          JSON.stringify({ success: false, message: 'Administrator accounts cannot be deleted' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await expect(userService.deleteClientUser('client-xyz', 'u-admin')).rejects.toThrow(
        'Administrator accounts cannot be deleted'
      );
    });

    it('userService.deleteClientUser extracts error.message from notFoundHandler on 404 Route Not Found instead of generic fallback', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              message: 'Route Not Found: DELETE /api/clients/client-xyz/users/u-99',
            },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await expect(userService.deleteClientUser('client-xyz', 'u-99')).rejects.toThrow(
        'Route Not Found: DELETE /api/clients/client-xyz/users/u-99'
      );
    });

    it('userService.deleteClientUser handles non-JSON / HTML 404 gracefully with helpful message', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response('<!DOCTYPE html><html><body>404 Not Found</body></html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html' },
        });
      });

      await expect(userService.deleteClientUser('client-xyz', 'u-99')).rejects.toThrow(
        'User or client not found (404)'
      );
    });

    it('userService.deleteClientUser extracts internal server error message from errorHandler (500)', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              message: 'Internal server error occurred',
            },
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await expect(userService.deleteClientUser('client-xyz', 'u-99')).rejects.toThrow(
        'Internal server error occurred'
      );
    });

    it('userService.updateClientUser extracts error.message from notFoundHandler on 404 Route Not Found instead of generic fallback', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              message: 'Route Not Found: PATCH /api/clients/client-abc/users/u-1',
            },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await expect(
        userService.updateClientUser('client-abc', 'u-1', { name: 'New Name' })
      ).rejects.toThrow('Route Not Found: PATCH /api/clients/client-abc/users/u-1');
    });

    it('userService.updateClientUser handles non-JSON 502 Bad Gateway gracefully', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        return new Response('Bad Gateway', {
          status: 502,
          headers: { 'Content-Type': 'text/plain' },
        });
      });

      await expect(
        userService.updateClientUser('client-abc', 'u-1', { name: 'New Name' })
      ).rejects.toThrow('Server error (502): Please try again later');
    });
  });

  describe('4. Regression: Existing User Functionality Preserved', () => {
    it('getClientUsers continues to return paginated client users', async () => {
      mockPrisma.client.findUnique.mockResolvedValue({ id: 'client-1' });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: 'u1', name: 'User 1', email: 'u1@test.com', role: 'CLIENT' },
      ]);
      mockPrisma.user.count.mockResolvedValue(1);

      const req: any = {
        params: { clientId: 'client-1' },
        query: { page: '1', limit: '10' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await getClientUsers(req, res);

      expect(res.getStatusCode()).toBe(200);
      expect(res.getBody().success).toBe(true);
      expect(res.getBody().users).toHaveLength(1);
    });

    it('resetUserPassword continues to work for CLIENT users and rejects non-CLIENT', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u-client',
        role: 'CLIENT',
      });
      mockPrisma.user.update.mockResolvedValue({ id: 'u-client' });

      const req: any = {
        params: { userId: 'u-client' },
        user: { id: 'admin-1', role: 'ADMIN' },
      };
      const res = createMockRes();

      await resetUserPassword(req, res);

      expect(res.getStatusCode()).toBe(200);
      expect(res.getBody().success).toBe(true);
      expect(res.getBody().temporaryPassword).toBeDefined();

      // Non-CLIENT user reset rejection
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u-admin',
        role: 'ADMIN',
      });
      const res2 = createMockRes();
      await resetUserPassword(req, res2);
      expect(res2.getStatusCode()).toBe(403);
    });
  });
});
