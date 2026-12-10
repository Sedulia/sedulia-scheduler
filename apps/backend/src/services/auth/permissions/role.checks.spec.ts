// The role checks of @CheckPolicies hold whether or not billing is configured, and billing off still limits nothing.
// The real guard, permissions service, exception filter and controllers; no database, no mail, no Stripe.
// Run from the repository root:  pnpm exec jest -c apps/backend/jest.config.cjs apps/backend/src/services/auth/permissions

jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({
  NotificationService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service', () => ({ WebhooksService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service', () => ({ AutopostService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({ OAuthService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/payment/payment.service', () => ({ PaymentService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
jest.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
jest.mock('@gitroom/nestjs-libraries/chat/mcp.relay.service', () => ({ McpRelayService: class {} }));
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({ AuthService: class {} }));

import { INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { SettingsController } from '@gitroom/backend/api/routes/settings.controller';
import { UsersController } from '@gitroom/backend/api/routes/users.controller';
import { OAuthAppController } from '@gitroom/backend/api/routes/oauth-app.controller';
import { OAuthAuthorizedController } from '@gitroom/backend/api/routes/oauth.controller';
import { PoliciesGuard } from '@gitroom/backend/services/auth/permissions/permissions.guard';
import { PermissionsService } from '@gitroom/backend/services/auth/permissions/permissions.service';
import { SubscriptionExceptionFilter } from '@gitroom/backend/services/auth/permissions/subscription.exception';
import { AuthorizationActions, Sections } from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { WebhooksService } from '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service';

// every count a plan limit would read; with billing off none of them may be asked
const counts = {
  getSubscriptionByOrganizationId: jest.fn(),
  getSubscription: jest.fn(),
  countPostsFromDay: jest.fn(),
  getIntegrationsList: jest.fn(),
  getIntegrationByInternalId: jest.fn(),
  getTotal: jest.fn(),
};

const organizations = {
  getTeam: jest.fn(),
  inviteTeamMember: jest.fn(),
  deleteTeamMember: jest.fn(),
  updateApiKey: jest.fn(),
  updateShortlinkPreference: jest.fn(),
};

const oauth = {
  getApp: jest.fn(),
  createApp: jest.fn(),
  updateApp: jest.fn(),
  deleteApp: jest.fn(),
  rotateSecret: jest.fn(),
  validateAuthorizationRequest: jest.fn(),
  createAuthorizationCode: jest.fn(),
  pkceBinding: jest.fn(),
};

let app: INestApplication;
let url: string;

async function start() {
  const providers = [
    PermissionsService,
    { provide: APP_GUARD, useClass: PoliciesGuard },
    { provide: SubscriptionService, useValue: counts },
    { provide: PostsService, useValue: counts },
    { provide: IntegrationService, useValue: counts },
    { provide: WebhooksService, useValue: counts },
    { provide: OrganizationService, useValue: organizations },
    { provide: OAuthService, useValue: oauth },
  ];
  const controllers = [SettingsController, UsersController, OAuthAppController, OAuthAuthorizedController];
  // the users controller's other dependencies are never called here
  const unused = (Reflect.getMetadata('design:paramtypes', UsersController) as any[])
    .filter((type) => !providers.some((p: any) => p.provide === type))
    .map((type) => ({ provide: type, useValue: {} }));
  @Module({ controllers, providers: [...providers, ...unused] })
  class App {}
  const module = await Test.createTestingModule({ imports: [App] }).compile();
  app = module.createNestApplication();
  // what AuthMiddleware leaves on a signed in request
  app.use((req: any, _res: any, next: () => void) => {
    req.user = { id: 'u-me', email: 'me@example.test' };
    req.org = {
      id: 'org-1',
      franchiseId: req.headers['x-franchise'] || null,
      createdAt: new Date(),
      users: [{ role: req.headers['x-role'] }],
    };
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  app.useGlobalFilters(new SubscriptionExceptionFilter());
  await app.listen(0);
  url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
}

type Role = 'USER' | 'ADMIN' | 'SUPERADMIN';

async function call(role: Role, method: string, path: string, body?: unknown, franchise?: string) {
  const res = await fetch(url + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-role': role, ...(franchise ? { 'x-franchise': franchise } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  await res.text();
  return res.status;
}

const APPROVE = { client_id: 'client-1', action: 'approve' };

// [name, method, path, body, the call that must not happen when refused]
const ACTS: [string, string, string, unknown, jest.Mock][] = [
  ['reads the team', 'GET', '/settings/team', undefined, organizations.getTeam],
  ['invites a member or an admin', 'POST', '/settings/team', { email: 'new@example.test', role: 'ADMIN', sendEmail: false }, organizations.inviteTeamMember],
  ['removes a member', 'DELETE', '/settings/team/u-other', undefined, organizations.deleteTeamMember],
  ['rotates the API key', 'POST', '/user/api-key/rotate', undefined, organizations.updateApiKey],
  ['changes the short link setting', 'POST', '/settings/shortlink', { shortlink: 'ASK' }, organizations.updateShortlinkPreference],
  ['reads the OAuth app', 'GET', '/user/oauth-app', undefined, oauth.getApp],
  ['creates an OAuth app', 'POST', '/user/oauth-app', { name: 'app', redirectUrl: 'https://app.example/cb' }, oauth.createApp],
  ['updates the OAuth app', 'PUT', '/user/oauth-app', {}, oauth.updateApp],
  ['deletes the OAuth app', 'DELETE', '/user/oauth-app', undefined, oauth.deleteApp],
  ['rotates the OAuth app secret', 'POST', '/user/oauth-app/rotate-secret', undefined, oauth.rotateSecret],
  ['approves an OAuth app', 'POST', '/oauth/authorize', APPROVE, oauth.createAuthorizationCode],
];

const ENV = { ...process.env };

beforeEach(async () => {
  delete process.env.STRIPE_PUBLISHABLE_KEY;
  for (const mock of [...Object.values(counts), ...Object.values(organizations), ...Object.values(oauth)]) {
    mock.mockReset().mockResolvedValue({});
  }
  oauth.validateAuthorizationRequest.mockResolvedValue({ id: 'app-1', dynamic: false, redirectUrl: 'https://app.example/cb' });
  oauth.createAuthorizationCode.mockResolvedValue('code-1');
  await start();
});

afterEach(async () => {
  await app.close();
  process.env = { ...ENV };
});

describe.each([
  ['unset', undefined],
  ['set', 'pk_test_roles'],
])('STRIPE_PUBLISHABLE_KEY %s', (_name, key) => {
  beforeEach(() => {
    if (key) {
      process.env.STRIPE_PUBLISHABLE_KEY = key;
      counts.getSubscriptionByOrganizationId.mockResolvedValue({ subscriptionTier: 'PRO' });
    }
  });

  it.each(ACTS)('a USER who %s is refused with 403', async (_act, method, path, body, effect) => {
    expect(await call('USER', method, path, body)).toBe(403);
    expect(effect).not.toHaveBeenCalled();
  });

  describe.each<Role>(['ADMIN', 'SUPERADMIN'])('%s', (role) => {
    it.each(ACTS)('%#: %s', async (_act, method, path, body, effect) => {
      expect(await call(role, method, path, body)).toBeLessThan(300);
      expect(effect).toHaveBeenCalled();
    });
  });

  // HttpForbiddenException would sign the person out; 402 would offer them a payment page
  it('the refusal is a plain 403 with a message, and signs nobody out', async () => {
    const res = await fetch(url + '/user/api-key/rotate', { method: 'POST', headers: { 'x-role': 'USER' } });
    expect(res.status).toBe(403);
    expect(res.headers.get('logout')).toBeNull();
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await res.json()).message).toBe('Only a workspace admin can do this');
  });

  it('a USER may still deny an OAuth app', async () => {
    expect(await call('USER', 'POST', '/oauth/authorize', { ...APPROVE, action: 'deny' })).toBeLessThan(300);
    expect(oauth.createAuthorizationCode).not.toHaveBeenCalled();
  });

  // In a franchise's location workspace the owner alone holds the key and the members list
  it.each<[string, string, unknown, jest.Mock]>([
    ['POST', '/user/api-key/rotate', undefined, organizations.updateApiKey],
    ['POST', '/oauth/authorize', APPROVE, oauth.createAuthorizationCode],
  ])('franchise linked: %s %s is the owner only', async (method, path, body, effect) => {
    expect(await call('ADMIN', method, path, body, 'fr-1')).toBe(403);
    expect(await call('USER', method, path, body, 'fr-1')).toBe(403);
    expect(effect).not.toHaveBeenCalled();
    expect(await call('SUPERADMIN', method, path, body, 'fr-1')).toBeLessThan(300);
  });
});

describe('billing off limits nothing', () => {
  const QUANTITIES = Object.values(Sections).filter((section) => section !== Sections.ADMIN);

  // undefined is what the guard reads on the public API, whose middleware nests the role one level deeper
  it.each(['USER', 'ADMIN', 'SUPERADMIN', undefined])('every section but ADMIN passes for %s, with no count read', async (role) => {
    const service = app.get(PermissionsService);
    const requested = QUANTITIES.map((s) => [AuthorizationActions.Create, s] as [AuthorizationActions, Sections]);
    const ability = await service.check('org-1', new Date(0), role as Role, requested);
    for (const [action, section] of requested) {
      expect([section, ability.can(action, section)]).toEqual([section, true]);
    }
    for (const mock of Object.values(counts)) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it('no public API or provisioning route asks for a role, so the API key keeps working as before', () => {
    const root = join(__dirname, '../../../public-api');
    const sources = (readdirSync(root, { recursive: true }) as string[]).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.spec.ts')
    );
    expect(sources.length).toBeGreaterThan(3);
    expect(sources.filter((file) => readFileSync(join(root, file), 'utf8').includes('Sections.ADMIN'))).toEqual([]);
  });
});
