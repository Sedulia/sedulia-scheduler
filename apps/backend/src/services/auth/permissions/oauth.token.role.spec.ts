// An OAuth app's token acts as the whole workspace, so it acts only while its approver is an admin or the owner there.
// The real repository and service over the in-memory prisma stand-in; the membership filter is the repository's own.

import { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';

type Member = { userId: string; role: string; disabled: boolean };

// answers findByAccessToken the way prisma would for the `where` the repository sends on the memberships
const service = (franchiseId: string | null, approver: string, members: Member[]) => {
  const model = {
    findFirst: async ({ include }: any) => {
      const { where } = include.organization.include.users;
      const users = members.filter((m) => where.role.in.includes(m.role) && m.disabled === where.disabled);
      return { userId: approver, organization: { franchiseId, users } };
    },
  };
  const repository = new OAuthRepository({} as any, { model: { oAuthAuthorization: model } } as any, {} as any);
  return new OAuthService(repository);
};

const MEMBERS: Member[] = [
  { userId: 'owner', role: 'SUPERADMIN', disabled: false },
  { userId: 'admin', role: 'ADMIN', disabled: false },
  { userId: 'member', role: 'USER', disabled: false },
  { userId: 'disabled-admin', role: 'ADMIN', disabled: true },
];

beforeAll(() => {
  process.env.JWT_SECRET = 'jwt-secret-for-tests';
});

it.each([
  ['owner', null, true],
  ['admin', null, true],
  ['member', null, false],
  ['disabled-admin', null, false],
  ['removed', null, false],
  ['owner', 'fr', true],
  ['admin', 'fr', false],
  ['member', 'fr', false],
])('a token approved by %s (franchise %s) acts: %s', async (approver, franchise, acts) => {
  expect((await service(franchise, approver, MEMBERS).getOrgByOAuthToken('pos_x')) !== null).toBe(acts);
});
