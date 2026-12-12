-- AlterEnum: add DGM to DeviceType idempotently
ALTER TYPE "DeviceType" ADD VALUE IF NOT EXISTS 'DGM';
