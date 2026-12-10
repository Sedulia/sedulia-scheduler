// The members list, the API key and what acts with its power belong to a workspace's owner and admins, billing or not.
export const isWorkspaceAdmin = (role?: string) => role === 'ADMIN' || role === 'SUPERADMIN';
