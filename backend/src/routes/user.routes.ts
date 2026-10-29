import { Router } from 'express';
import {
  getClientUsers,
  createClientUser,
  resetUserPassword,
  updateClientUser,
  deleteClientUser
} from '../controllers/user.controller';
import { authenticateUser, requireAdmin } from '../middleware/auth.middleware';

const router = Router();

// All user management endpoints require authentication and ADMIN role
router.use(authenticateUser);
router.use(requireAdmin);

export const clientUsersRouter = Router({ mergeParams: true });
clientUsersRouter.use(authenticateUser);
clientUsersRouter.use(requireAdmin);
clientUsersRouter.get('/', getClientUsers);
clientUsersRouter.post('/', createClientUser);
clientUsersRouter.patch('/:userId', updateClientUser);
clientUsersRouter.delete('/:userId', deleteClientUser);

export const usersBaseRouter = Router();
usersBaseRouter.use(authenticateUser);
usersBaseRouter.use(requireAdmin);
usersBaseRouter.post('/:userId/reset-password', resetUserPassword);
