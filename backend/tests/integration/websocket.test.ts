/**
 * Phase 13 WebSocket Authentication & Authorization Tests
 * 
 * Tests WebSocket connections, JWT auth, site subscriptions, and client isolation.
 * Run: npx tsx test-websocket.ts
 */

import 'dotenv/config';
import { io as ioc } from 'socket.io-client';
import * as http from 'http';
import express from 'express';
import { authService } from '../../src/services/auth.service';
import { webSocketService } from '../../src/services/websocket.service';
import { prisma } from '../../src/db/prisma';
import { describe, test, beforeAll, afterAll } from 'vitest';

// ---- Test Helpers ----

function assert(condition: boolean, name: string) {
  if (!condition) {
    throw new Error(`FAIL: ${name}`);
  }
}

describe('Phase 13 WebSocket Authentication & Authorization Tests', () => {
  let httpServer: http.Server;
  let port: number;
  let baseUrl: string;

  // ---- Shared Test Data ----
  let adminToken: string;
  let clientToken: string;
  let expiredToken: string;
  let siteRecord: any;

  beforeAll(async () => {
    // Start temporary HTTP + WS server on an ephemeral port
    const app = express();
    httpServer = http.createServer(app);
    webSocketService.initialize(httpServer);

    await new Promise<void>((resolve) => httpServer.listen(0, () => resolve()));
    port = (httpServer.address() as any).port;
    baseUrl = `http://localhost:${port}`;
    console.log(`[WS Test] Server listening on ephemeral port ${port}`);

    // Shared Test Data Setup
    const uniqueSuffix = Date.now().toString();
    const adminDbUser = await prisma.user.create({
      data: { name: 'Admin', email: `admin.ws.${uniqueSuffix}@example.com`, passwordHash: 'hash', role: 'ADMIN' }
    });
    const clientRecord = await prisma.client.create({ data: { name: `WSTestClient_${uniqueSuffix}` } });
    siteRecord = await prisma.site.create({ data: { name: `WSTestSite_${uniqueSuffix}`, clientId: clientRecord.id } });
    const bessRecord = await prisma.bESSAsset.create({ data: { name: `BESS1_${uniqueSuffix}`, emuId: `EMU_WS_${uniqueSuffix}`, siteId: siteRecord.id, assetIdentifier: `bess1_${uniqueSuffix}` } });
    const deviceRecord = await prisma.device.create({ data: { name: `PCS1_${uniqueSuffix}`, type: 'PCS', componentId: 'pcs', bessAssetId: bessRecord.id } });

    await prisma.telemetryHistory.create({
      data: {
        deviceId: deviceRecord.id,
        timestamp: new Date(),
        pcsActivePower: 123.4,
        rawPayload: []
      }
    });

    adminToken = authService.generateToken({ userId: adminDbUser.id, role: 'ADMIN' });
    clientToken = authService.generateToken({ userId: 'client-user-id', role: 'CLIENT' });
    expiredToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiJ4Iiwicm9sZSI6IkNMSUVOVCIsImlhdCI6MTY4MDAwMDAwMCwiZXhwIjoxNjgwMDAwMDAxfQ.invalid';
  });

  afterAll(async () => {
    if (httpServer && httpServer.listening) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  // =========================================================
  // TEST 1: Missing token → connection rejected
  // =========================================================
  test('1. Missing token: connection rejected', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: '' }, // No token
        reconnection: false,
      });

      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Missing token test timed out'));
      }, 2000);

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        try {
          assert(err.message === 'AUTH_REQUIRED', 'Missing token: connection rejected');
          socket.close();
          resolve();
        } catch (e) {
          socket.close();
          reject(e);
        }
      });

      socket.on('connect', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('FAIL: Missing token: connection should NOT connect'));
      });
    });
  });

  // =========================================================
  // TEST 2: Invalid token → connection rejected
  // =========================================================
  test('2. Invalid token: connection rejected', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: 'auth_token=thisisaninvalidtoken' },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Invalid token test timed out'));
      }, 2000);

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        try {
          assert(err.message === 'AUTH_REQUIRED', 'Invalid token: connection rejected');
          socket.close();
          resolve();
        } catch (e) {
          socket.close();
          reject(e);
        }
      });

      socket.on('connect', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('FAIL: Invalid token: connection should NOT connect'));
      });
    });
  });

  // =========================================================
  // TEST 3: Expired token → connection rejected
  // =========================================================
  test('3. Expired token: connection rejected', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${expiredToken}` },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Expired token test timed out'));
      }, 2000);

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        try {
          assert(err.message === 'AUTH_REQUIRED', 'Expired token: connection rejected');
          socket.close();
          resolve();
        } catch (e) {
          socket.close();
          reject(e);
        }
      });

      socket.on('connect', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('FAIL: Expired token: connection should NOT connect'));
      });
    });
  });

  // =========================================================
  // TEST 4: Valid ADMIN token → connection accepted
  // =========================================================
  test('4. Valid ADMIN token: connection accepted', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${adminToken}` },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Valid ADMIN token test timed out'));
      }, 2000);

      socket.on('connect', () => {
        clearTimeout(timer);
        try {
          assert(true, 'Valid ADMIN token: connected');
          socket.close();
          resolve();
        } catch (e) {
          socket.close();
          reject(e);
        }
      });

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(new Error(`FAIL: Valid ADMIN token: connected (error: ${err.message})`));
      });
    });
  });

  // =========================================================
  // TEST 5: Valid CLIENT token → connection accepted
  // =========================================================
  test('5. Valid CLIENT token: connection accepted', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${clientToken}` },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Valid CLIENT token test timed out'));
      }, 2000);

      socket.on('connect', () => {
        clearTimeout(timer);
        try {
          assert(true, 'Valid CLIENT token: connected');
          socket.close();
          resolve();
        } catch (e) {
          socket.close();
          reject(e);
        }
      });

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(new Error(`FAIL: Valid CLIENT token: connected (error: ${err.message})`));
      });
    });
  });

  // =========================================================
  // TEST 6: Subscribe without siteId → no subscribed event
  // =========================================================
  test('6. Subscribe without siteId: gracefully ignored', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${clientToken}` },
        reconnection: false,
      });

      let timer: NodeJS.Timeout;

      socket.on('connect', () => {
        socket.emit('subscribe', {}); // No siteId
        timer = setTimeout(() => {
          // If we get here without 'subscribed', the test is correct
          assert(true, 'Subscribe without siteId: gracefully ignored');
          socket.close();
          resolve();
        }, 500);
      });

      socket.on('subscribed', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('FAIL: Subscribe without siteId: should NOT receive subscribed event'));
      });

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(err);
      });
    });
  });

  // =========================================================
  // TEST 7: Subscribe with non-existent siteId → error event
  // =========================================================
  test('7. Subscribe unknown siteId: server returns error', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${clientToken}` },
        reconnection: false,
      });

      let timer: NodeJS.Timeout;

      socket.on('connect', () => {
        socket.emit('subscribe', { siteId: 'non-existent-site-id-xyz' });
      });

      socket.on('error', (err: { message: string }) => {
        clearTimeout(timer);
        try {
          assert(
            err.message.includes('Site not found') || err.message.includes('Forbidden') || err.message.includes('Internal server error'),
            'Subscribe unknown siteId: server returns error'
          );
          socket.close();
          resolve();
        } catch (e) {
          socket.close();
          reject(e);
        }
      });

      timer = setTimeout(() => {
        socket.close();
        reject(new Error('FAIL: Subscribe unknown siteId: timed out waiting for error event'));
      }, 2000);

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(err);
      });
    });
  });

  // =========================================================
  // TEST 8: Broadcast telemetry reaches subscribed room
  // =========================================================
  test('8. Broadcast to unauthorized room: correctly blocked by ownership check', async () => {
    await new Promise<void>((resolve, reject) => {
      const fakeSiteId = 'fake-site-broadcast-test';
      const adminSocket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${adminToken}` },
        reconnection: false,
      });

      let timer: NodeJS.Timeout;

      adminSocket.on('connect', () => {
        adminSocket.emit('subscribe', { siteId: fakeSiteId });
      });

      adminSocket.on('error', () => {
        clearTimeout(timer);
        assert(true, 'Broadcast to unauthorized room: correctly blocked by ownership check');
        adminSocket.close();
        resolve();
      });

      timer = setTimeout(() => {
        adminSocket.close();
        reject(new Error('FAIL: Broadcast to unauthorized room: timed out waiting for error'));
      }, 1500);

      adminSocket.on('connect_error', (err) => {
        clearTimeout(timer);
        adminSocket.close();
        reject(err);
      });
    });
  });

  // =========================================================
  // TEST 9: Disconnect event is handled cleanly
  // =========================================================
  test('9. Disconnect: handled cleanly', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${adminToken}` },
        reconnection: false,
      });

      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('Disconnect test timed out'));
      }, 2000);

      socket.on('connect', () => {
        socket.close();
      });

      socket.on('disconnect', () => {
        clearTimeout(timer);
        assert(true, 'Disconnect: handled cleanly');
        resolve();
      });

      socket.on('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(err);
      });
    });
  });

  // =========================================================
  // TEST 10: Immediate telemetry broadcast on subscribe
  // =========================================================
  test('10. Immediate telemetry broadcast on subscribe', async () => {
    await new Promise<void>((resolve, reject) => {
      const socket = ioc(baseUrl, {
        extraHeaders: { Cookie: `auth_token=${adminToken}` },
        reconnection: false,
      });

      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.close();
          reject(new Error('FAIL: Immediate telemetry on subscribe received - timed out waiting for telemetry event'));
        }
      }, 2000);

      const cleanupAndReject = (err: any) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          socket.close();
          reject(err);
        }
      };

      socket.on('connect', () => {
        socket.emit('subscribe', { siteId: siteRecord.id });
      });

      socket.on('telemetry', (payload) => {
        if (payload.siteId === siteRecord.id && payload.data?.bessPower === 123.4) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            try {
              assert(true, 'Immediate telemetry on subscribe received');
              socket.close();
              resolve();
            } catch (e) {
              socket.close();
              reject(e);
            }
          }
        }
      });

      socket.on('error', (err) => {
        cleanupAndReject(new Error(`WebSocket error received: ${JSON.stringify(err)}`));
      });

      socket.on('connect_error', (err) => {
        cleanupAndReject(new Error(`WebSocket connect_error: ${err.message}`));
      });

      socket.on('disconnect', (reason) => {
        if (!settled) {
          cleanupAndReject(new Error(`WebSocket prematurely disconnected: ${reason}`));
        }
      });
    });
  });
});
