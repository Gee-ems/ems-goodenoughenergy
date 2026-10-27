import { authenticatedFetch, API_BASE } from '../../utils/apiClient';
import type {
  ClientUser,
  ClientUserCreatePayload,
  ClientUserCreateResponse,
  ClientUserResetResponse,
  ClientUserUpdatePayload,
  ClientUserUpdateResponse,
  ClientUserDeleteResponse
} from './user.types';


function extractApiErrorMessage(data: any, response: Response, defaultMessage: string): string {
  if (typeof data?.message === 'string' && data.message.trim()) {
    return data.message.trim();
  }
  if (typeof data?.error?.message === 'string' && data.error.message.trim()) {
    return data.error.message.trim();
  }
  if (typeof data?.error === 'string' && data.error.trim()) {
    return data.error.trim();
  }
  if (response.status === 401) {
    return 'Unauthorized: Please log in again';
  }
  if (response.status === 403) {
    return 'Forbidden: You do not have permission to perform this action';
  }
  if (response.status === 404) {
    return 'User or client not found (404)';
  }
  if (response.status >= 500) {
    return `Server error (${response.status}): Please try again later`;
  }
  return defaultMessage;
}

export const userService = {
  getClientUsers: async (clientId: string, page: number = 1, limit: number = 10, search: string = ''): Promise<{ users: ClientUser[], pagination: any }> => {

    let url = `${API_BASE}/api/clients/${clientId}/users?page=${page}&limit=${limit}`;
    if (search) {
      url += `&search=${encodeURIComponent(search)}`;
    }

    const response = await authenticatedFetch(url, {
      method: 'GET',
      headers: { 
        'Content-Type': 'application/json'
      },
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(extractApiErrorMessage(errData, response, 'Failed to fetch client users'));
    }

    const data = await response.json();
    
    if (!data.success) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to fetch client users'));
    }

    return {
      users: data.users || [],
      pagination: data.pagination
    };
  },

  createClientUser: async (clientId: string, payload: ClientUserCreatePayload): Promise<ClientUserCreateResponse> => {

    const response = await authenticatedFetch(`${API_BASE}/api/clients/${clientId}/users`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: payload.name.trim(),
        email: payload.email.trim()
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to create user'));
    }
    
    if (!data.success) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to create user'));
    }

    return {
      user: data.user,
      temporaryPassword: data.temporaryPassword,
      invitation: data.invitation
    };
  },

  resetUserPassword: async (userId: string): Promise<ClientUserResetResponse> => {

    const response = await authenticatedFetch(`${API_BASE}/api/users/${userId}/reset-password`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json'
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to reset password'));
    }
    
    if (!data.success) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to reset password'));
    }

    return {
      message: data.message,
      temporaryPassword: data.temporaryPassword
    };
  },

  updateClientUser: async (clientId: string, userId: string, payload: ClientUserUpdatePayload): Promise<ClientUserUpdateResponse> => {
    const response = await authenticatedFetch(`${API_BASE}/api/clients/${encodeURIComponent(clientId)}/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: payload.name.trim()
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to update user'));
    }

    if (!data.success) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to update user'));
    }

    return {
      success: true,
      user: data.user,
      message: data.message
    };
  },

  deleteClientUser: async (clientId: string, userId: string): Promise<ClientUserDeleteResponse> => {
    const response = await authenticatedFetch(`${API_BASE}/api/clients/${encodeURIComponent(clientId)}/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json'
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to delete user'));
    }

    if (!data.success) {
      throw new Error(extractApiErrorMessage(data, response, 'Failed to delete user'));
    }

    return {
      success: true,
      message: data.message || 'User deleted successfully'
    };
  }
};
