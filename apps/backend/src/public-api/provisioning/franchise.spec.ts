// Tests for the franchise record's provisioning routes and for the team rules of a linked location workspace.
// Prisma is the in-memory stand-in of the retention tests; the mail transport is a stub nodemailer behind the real
// EmailService. Nothing here opens a database, runs prisma generate or db push, or sends a mail.
// Run from the repository root:  pnpm exec jest -c apps/backend/jest.config.cjs apps/backend/src/public-api/provisioning

const mockSendMail = jest.fn();
jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: () => ({ sendMail: (...a: any[]) => mockSendMail(...a) }) },
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({
  NotificationService: class {},
}));
// what the users and OAuth controllers pull in and these tests never call
jest.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
jest.mock('@gitroom/nestjs-libraries/services/payment/payment.service', () => ({ PaymentService: class {} }));
jest.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
jest.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
jest.mock('@gitroom/nestjs-libraries/chat/mcp.relay.service', () => ({ McpRelayService: class {} }));
jest.mock('@gitroom/backend/services/auth/auth.service', () => ({ AuthService: class {} }));
jest.mock('@gitroom/backend/services/auth/permissions/permissions.ability', () => ({ CheckPolicies: () => () => undefined }));

import { INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { TemporalService } from 'nestjs-temporal-core';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { FakePrisma } from '@gitroom/nestjs-libraries/database/prisma/retention/test-support/fake.prisma';
import { FranchiseController } from '@gitroom/backend/public-api/provisioning/franchise.controller';
import { UsersController } from '@gitroom/backend/api/routes/users.controller';
import { OAuthAuthorizedController } from '@gitroom/backend/api/routes/oauth.controller';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';

const TOKEN = 'T0ken._~+/=-abcdefghijklmnopqrstuvwxyz0123456789';
const BASE = '/public/v1/provisioning';
const F = 'f'.repeat(32);
const F2 = 'e'.repeat(32);
const WS_A = 'a'.repeat(32);
const WS_B = 'b'.repeat(32);
const WS_FREE = 'c'.repeat(32);
const BRAND = 'brand@franchisor.example';
const PAYER_A = 'payer-a@location.example';
const ADMIN_A = 'admin-a@location.example';
const USER_A = 'user-a@location.example';
const APPROVER = 'approver@franchisor.example';
const APPROVER_2 = 'second@franchisor.example';

const seed = () => ({
  organization: [
    { id: 'org-a', externalRef: WS_A, name: 'loc_a', apiKey: 'key-org-a', deletedAt: null, franchiseId: null },
    { id: 'org-b', externalRef: WS_B, name: 'loc_b', apiKey: 'key-org-b', deletedAt: null, franchiseId: null },
    { id: 'org-free', externalRef: WS_FREE, name: 'free', apiKey: 'key-free', deletedAt: null, franchiseId: null },
  ],
  user: [
    { id: 'u-payer', email: PAYER_A, providerName: 'LOCAL', deletedAt: null },
    { id: 'u-admin', email: ADMIN_A, providerName: 'LOCAL', deletedAt: null },
    { id: 'u-user', email: USER_A, providerName: 'LOCAL', deletedAt: null },
  ],
  userOrganization: [
    { id: 'm-payer', userId: 'u-payer', organizationId: 'org-a', role: 'SUPERADMIN', disabled: false },
    { id: 'm-admin', userId: 'u-admin', organizationId: 'org-a', role: 'ADMIN', disabled: false },
    { id: 'm-user', userId: 'u-user', organizationId: 'org-a', role: 'USER', disabled: false },
    { id: 'm-free', userId: 'u-payer', organizationId: 'org-free', role: 'SUPERADMIN', disabled: false },
  ],
});

let app: INestApplication;
let url: string;
let db: FakePrisma;

async function start() {
  db = new FakePrisma(seed());
  const repo = { model: db };
  @Module({
    controllers: [FranchiseController],
    providers: [
      EmailService,
      { provide: TemporalService, useValue: {} },
      { provide: PrismaRepository, useValue: repo },
      { provide: PrismaTransaction, useValue: repo },
    ],
  })
  class App {}
  const module = await Test.createTestingModule({ imports: [App] }).compile();
  app = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  await app.listen(0);
  url = await app.getUrl();
  url = url.replace('[::1]', '127.0.0.1');
}

async function call(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
  const res = await fetch(url + BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(headers ?? { authorization: `Bearer ${TOKEN}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}

const franchise = () => call('PUT', `/franchises/${F}`, { name: 'brand', ownerEmail: BRAND });
const link = (ws: string, ref = F) => call('PUT', `/franchises/${ref}/workspaces/${ws}`, {});
const addApprover = (email: string) => call('PUT', `/franchises/${F}/approvers`, { email });
const removeApprover = (email: string) => call('DELETE', `/franchises/${F}/approvers`, { email });

const userByEmail = (email: string) => db.data.user.find((u) => u.email === email);
const roleOf = (email: string, org: string) =>
  db.data.userOrganization.find((m) => m.userId === userByEmail(email)?.id && m.organizationId === org)?.role;
const org = (id: string) => db.data.organization.find((o) => o.id === id)!;
const approverEmails = () =>
  db.data.franchiseApprover.map((a) => db.data.user.find((u) => u.id === a.userId)!.email).sort();
const mailsTo = (email: string) => mockSendMail.mock.calls.filter(([m]) => m.to === email);

beforeEach(async () => {
  process.env.PROVISIONING_TOKEN = TOKEN;
  process.env.EMAIL_PROVIDER = 'nodemailer';
  process.env.EMAIL_FROM_ADDRESS = 'hello@social.example';
  process.env.EMAIL_FROM_NAME = 'Social';
  process.env.FRONTEND_URL = 'https://social.example';
  process.env.JWT_SECRET = 'jwt-secret-for-tests';
  mockSendMail.mockReset().mockResolvedValue({});
  await start();
});

afterEach(async () => {
  await app.close();
});

describe('creating a franchise and linking workspaces', () => {
  it('creates a franchise with "location posts need the franchisor" on, and two linked workspaces carry its id', async () => {
    const made = await franchise();
    expect(made.status).toBe(201);
    expect(made.body).toEqual({
      externalRef: F,
      name: 'brand',
      ownerEmail: BRAND,
      settings: { locationNeedsFranchisor: true, franchisorNeedsLocation: false, locationMayPost: true },
      created: true,
    });
    expect((await link(WS_A)).status).toBe(201);
    expect((await link(WS_B)).status).toBe(201);
    const id = db.data.franchise[0].id;
    expect([org('org-a').franchiseId, org('org-b').franchiseId, org('org-free').franchiseId]).toEqual([id, id, null]);
  });

  it('changes the API key at the link, once, so a key seen before it opens nothing', async () => {
    await franchise();
    const linked = await link(WS_A);
    const key = org('org-a').apiKey;
    expect(key).not.toBe('key-org-a');
    expect(key.length).toBeGreaterThanOrEqual(32);
    expect(db.data.organization.filter((o) => o.apiKey === 'key-org-a')).toHaveLength(0);
    expect(linked.text).not.toContain(key);
    await link(WS_A);
    expect(org('org-a').apiKey).toBe(key);
    expect(org('org-free').apiKey).toBe('key-free');
  });

  it('is idempotent by externalRef: a repeat stores and mails nothing more', async () => {
    await franchise();
    await link(WS_A);
    const before = db.snapshot();
    const mails = mockSendMail.mock.calls.length;
    expect((await franchise()).status).toBe(200);
    expect((await link(WS_A)).status).toBe(200);
    expect(db.snapshot()).toEqual(before);
    expect(mockSendMail.mock.calls.length).toBe(mails);
  });

  it('refuses another owner address for the same franchise ref', async () => {
    await franchise();
    const other = await call('PUT', `/franchises/${F}`, { name: 'brand', ownerEmail: PAYER_A });
    expect(other.status).toBe(409);
    expect(db.data.franchise[0].ownerEmail).toBe(BRAND);
  });

  it('refuses a workspace that belongs to another franchise, an unknown one and a closed one', async () => {
    await franchise();
    await call('PUT', `/franchises/${F2}`, { name: 'other', ownerEmail: 'x@other.example' });
    await link(WS_A);
    expect((await link(WS_A, F2)).status).toBe(409);
    expect(org('org-a').franchiseId).toBe(db.data.franchise[0].id);
    expect((await link('d'.repeat(32))).status).toBe(404);
    org('org-b').deletedAt = new Date();
    expect((await link(WS_B)).status).toBe(409);
    expect(org('org-b').franchiseId).toBeNull();
  });

  it('writes nothing when the franchisor needs a sign in and mail cannot go', async () => {
    await franchise();
    delete process.env.EMAIL_FROM_ADDRESS;
    expect((await link(WS_A)).status).toBe(503);
    expect(org('org-a').franchiseId).toBeNull();
    expect(userByEmail(BRAND)).toBeUndefined();
  });
});

describe('the franchisor owns every location workspace', () => {
  it('makes the franchisor the one owner, whoever paid, and the location people plain members', async () => {
    await franchise();
    await link(WS_A);
    await link(WS_B);
    for (const id of ['org-a', 'org-b']) {
      expect(roleOf(BRAND, id)).toBe('SUPERADMIN');
      expect(db.data.userOrganization.filter((m) => m.organizationId === id && m.role !== 'USER')).toHaveLength(1);
    }
    expect([roleOf(PAYER_A, 'org-a'), roleOf(ADMIN_A, 'org-a'), roleOf(USER_A, 'org-a')]).toEqual(['USER', 'USER', 'USER']);
    expect(roleOf(PAYER_A, 'org-free')).toBe('SUPERADMIN');
    expect(userByEmail(BRAND)).toMatchObject({ password: '', providerName: 'LOCAL', isSuperAdmin: false });
    expect(mailsTo(BRAND)).toHaveLength(1);
  });
});

describe('approvers', () => {
  beforeEach(async () => {
    await franchise();
    await link(WS_A);
    await link(WS_B);
  });

  it('added once is a member of every linked workspace and gets one mail', async () => {
    const added = await addApprover(APPROVER);
    expect(added.status).toBe(201);
    expect([roleOf(APPROVER, 'org-a'), roleOf(APPROVER, 'org-b'), roleOf(APPROVER, 'org-free')]).toEqual(['USER', 'USER', undefined]);
    expect((await addApprover(APPROVER.toUpperCase())).status).toBe(200);
    expect(approverEmails()).toEqual([APPROVER]);
    expect(mailsTo(APPROVER)).toHaveLength(1);
    expect(added.text).not.toContain('forgot');
  });

  it('an approver with an account already gets one notice and no password link', async () => {
    await addApprover(USER_A);
    expect(mailsTo(USER_A)).toHaveLength(1);
    expect(mailsTo(USER_A)[0][0].html).not.toContain('/auth/forgot/');
  });

  it('joins a workspace linked after they were added, with no second mail', async () => {
    await addApprover(APPROVER);
    await link(WS_FREE);
    expect(roleOf(APPROVER, 'org-free')).toBe('USER');
    expect(mailsTo(APPROVER)).toHaveLength(1);
  });

  it('the franchisor address added as approver stays the owner', async () => {
    await addApprover(BRAND);
    expect(roleOf(BRAND, 'org-a')).toBe('SUPERADMIN');
  });

  it('refuses to remove the last approver', async () => {
    await addApprover(APPROVER);
    const refused = await removeApprover(APPROVER);
    expect(refused.status).toBe(409);
    expect(approverEmails()).toEqual([APPROVER]);
    expect(roleOf(APPROVER, 'org-a')).toBe('USER');
  });

  it('does not count an approver whose account is gone when it looks for the last one', async () => {
    await addApprover(APPROVER);
    await addApprover(APPROVER_2);
    userByEmail(APPROVER_2)!.deletedAt = new Date();
    expect((await removeApprover(APPROVER)).status).toBe(409);
  });

  it('removes one of two, with its memberships, and a repeat changes nothing', async () => {
    await addApprover(APPROVER);
    await addApprover(APPROVER_2);
    await call('PUT', `/franchises/${F}/workspaces/${WS_B}/approver`, { email: APPROVER });
    expect((await removeApprover(APPROVER)).body).toMatchObject({ removed: true });
    expect(approverEmails()).toEqual([APPROVER_2]);
    expect(roleOf(APPROVER, 'org-a')).toBeUndefined();
    // still the approver of location B, so still a member there
    expect(roleOf(APPROVER, 'org-b')).toBe('USER');
    expect((await removeApprover(APPROVER)).body).toMatchObject({ removed: false });
  });
});

describe('each location approver and the approval setting', () => {
  beforeEach(async () => {
    await franchise();
    await link(WS_A);
  });

  it('writes the location approver as a member of that workspace only', async () => {
    const set = await call('PUT', `/franchises/${F}/workspaces/${WS_A}/approver`, { email: 'boss@location.example' });
    expect(set.status).toBe(200);
    expect(org('org-a').franchiseApproverId).toBe(userByEmail('boss@location.example')!.id);
    expect(roleOf('boss@location.example', 'org-a')).toBe('USER');
    await call('PUT', `/franchises/${F}/workspaces/${WS_A}/approver`, { email: 'boss@location.example' });
    expect(mailsTo('boss@location.example')).toHaveLength(1);
  });

  it('refuses an approver or an override for a workspace that is not in the franchise', async () => {
    expect((await call('PUT', `/franchises/${F}/workspaces/${WS_FREE}/approver`, { email: USER_A })).status).toBe(409);
    expect((await call('PUT', `/franchises/${F}/workspaces/${WS_FREE}/settings`, { locationMayPost: false })).status).toBe(409);
    expect(org('org-free').franchiseApproverId).toBeUndefined();
  });

  it('sets the franchise default and one workspace override, and clears an override with null', async () => {
    const set = await call('PUT', `/franchises/${F}/settings`, { franchisorNeedsLocation: true });
    expect(set.body.settings).toEqual({ locationNeedsFranchisor: true, franchisorNeedsLocation: true, locationMayPost: true });
    await call('PUT', `/franchises/${F}/workspaces/${WS_A}/settings`, { locationNeedsFranchisor: false });
    expect(org('org-a').franchiseLocationNeedsFranchisor).toBe(false);
    await call('PUT', `/franchises/${F}/workspaces/${WS_A}/settings`, { locationNeedsFranchisor: null });
    expect(org('org-a').franchiseLocationNeedsFranchisor).toBeNull();
  });

  it.each([{}, { locationMayPost: 'no' }, { somethingElse: true }, { locationMayPost: null }])(
    'refuses the default setting %j',
    async (body) => {
      expect((await call('PUT', `/franchises/${F}/settings`, body)).status).toBe(400);
    }
  );
});

describe('a member with a role', () => {
  const add = (ws: string, email: string, role: string) => call('PUT', `/workspaces/${ws}/members`, { email, role });

  it('adds once, answers a repeat, and refuses to change a role it did not give', async () => {
    expect((await add(WS_FREE, 'new@free.example', 'ADMIN')).status).toBe(201);
    expect(roleOf('new@free.example', 'org-free')).toBe('ADMIN');
    expect((await add(WS_FREE, 'new@free.example', 'ADMIN')).status).toBe(200);
    expect((await add(WS_FREE, 'new@free.example', 'USER')).status).toBe(409);
    expect(mailsTo('new@free.example')).toHaveLength(1);
  });

  it('never makes an owner', async () => {
    expect((await add(WS_FREE, 'new@free.example', 'SUPERADMIN')).status).toBe(400);
  });

  it('in a location workspace adds plain members only', async () => {
    await franchise();
    await link(WS_A);
    expect((await add(WS_A, 'new@location.example', 'ADMIN')).status).toBe(409);
    expect((await add(WS_A, 'new@location.example', 'USER')).status).toBe(201);
  });
});

describe('only the provisioning key reaches the franchise record', () => {
  const writes: [string, string, unknown][] = [
    ['PUT', `/franchises/${F}`, { name: 'brand', ownerEmail: BRAND }],
    ['PUT', `/franchises/${F}/workspaces/${WS_B}`, {}],
    ['PUT', `/franchises/${F}/settings`, { locationNeedsFranchisor: false }],
    ['PUT', `/franchises/${F}/workspaces/${WS_A}/settings`, { locationNeedsFranchisor: false }],
    ['PUT', `/franchises/${F}/workspaces/${WS_A}/approver`, { email: USER_A }],
    ['PUT', `/franchises/${F}/approvers`, { email: USER_A }],
    ['DELETE', `/franchises/${F}/approvers`, { email: APPROVER }],
    ['PUT', `/workspaces/${WS_A}/members`, { email: 'new@location.example', role: 'ADMIN' }],
  ];
  // what a location's USER, ADMIN or owner can present: a signed in session, or the workspace's own API key
  const callers: [string, Record<string, string>][] = [
    ['a session', { cookie: 'auth=a.session.jwt', auth: 'a.session.jwt' }],
    ['the workspace API key', { authorization: 'key-org-a' }],
    ['the workspace API key as a bearer', { authorization: 'Bearer key-org-a' }],
  ];

  it.each(callers)('%s is refused with 403 on every route and nothing changes', async (_, headers) => {
    await franchise();
    await link(WS_A);
    await addApprover(APPROVER);
    await addApprover(APPROVER_2);
    if (headers.authorization) {
      headers = { authorization: headers.authorization.replace('key-org-a', org('org-a').apiKey) };
    }
    const before = db.snapshot();
    for (const [method, path, body] of writes) {
      expect([path, (await call(method, path, body, headers)).status]).toEqual([path, 403]);
    }
    expect(db.snapshot()).toEqual(before);
  });

  it('does not exist while the key is blank', async () => {
    process.env.PROVISIONING_TOKEN = '';
    expect((await franchise()).status).toBe(404);
  });

  it('is written by the provisioning folder and nothing else', () => {
    const root = join(__dirname, '..', '..', '..', '..', '..');
    // a write to either franchise table, or a franchise column or relation inside a write's data
    const writing =
      /\.franchise(Approver)?\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b|data:\s*\{[^}]*(\bfranchise(Id|ApproverId|LocationNeedsFranchisor|FranchisorNeedsLocation|LocationMayPost)\b\s*[:,}]|\bfranchise\s*:)/;
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!['node_modules', 'dist', '.next', 'test-support'].includes(entry.name)) {
            walk(path);
          }
        } else if (/\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) && writing.test(readFileSync(path, 'utf8'))) {
          found.push(relative(root, path));
        }
      }
    };
    walk(join(root, 'apps'));
    walk(join(root, 'libraries'));
    expect(found.sort()).toEqual(['apps/backend/src/public-api/provisioning/franchise.repository.ts']);
  });
});

describe('the team of a location workspace', () => {
  let repository: OrganizationRepository;
  let service: OrganizationService;
  let sent: any[];

  beforeEach(async () => {
    await franchise();
    await link(WS_A);
    await addApprover(APPROVER);
    await call('PUT', `/franchises/${F}/workspaces/${WS_A}/approver`, { email: 'boss@location.example' });
    const repo: any = { model: db };
    repository = new OrganizationRepository(repo, repo, repo, repo);
    // getOrgsByUserId joins organizations to memberships, which the stand-in does not
    repository.getOrgsByUserId = (async (userId: string) =>
      db.data.userOrganization
        .filter((m) => m.userId === userId)
        .map((m) => ({ ...org(m.organizationId), users: [{ role: m.role }] }))) as any;
    sent = [];
    service = new OrganizationService(repository, { sendEmail: async (...a: any[]) => sent.push(a) } as any);
  });

  // the organization as the session carries it: its columns and the caller's own membership
  const as = (role: string, id = 'org-a') => ({ ...org(id), users: [{ role }] }) as any;
  const inviter = { email: 'someone@location.example' } as any;

  it.each(['USER', 'ADMIN'])('a %s cannot invite or remove anyone (403)', async (role) => {
    const before = db.snapshot();
    await expect(
      service.inviteTeamMember(as(role), inviter, { email: 'x@y.example', role: 'ADMIN', sendEmail: true } as any)
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.deleteTeamMember(as(role), 'u-user')).rejects.toMatchObject({ status: 403 });
    expect(sent).toHaveLength(0);
    expect(db.snapshot()).toEqual(before);
  });

  it('the owner removes a member but not an approver, the location approver or the franchisor', async () => {
    for (const email of [APPROVER, 'boss@location.example', BRAND]) {
      await expect(service.deleteTeamMember(as('SUPERADMIN'), userByEmail(email)!.id)).rejects.toMatchObject({ status: 403 });
    }
    await service.deleteTeamMember(as('SUPERADMIN'), 'u-user');
    expect(roleOf(USER_A, 'org-a')).toBeUndefined();
  });

  it('an invitation, even one signed before the link, joins as a plain member', async () => {
    db.data.user.push({ id: 'u-late', email: 'late@location.example', providerName: 'LOCAL', deletedAt: null });
    await repository.addUserToOrg('u-late', 'invite-1', 'org-a', 'ADMIN');
    expect(roleOf('late@location.example', 'org-a')).toBe('USER');
  });

  it('a workspace with no franchise behaves as before', async () => {
    const free = as('USER', 'org-free');
    const { url: invite } = await service.inviteTeamMember(free, inviter, { email: 'x@y.example', role: 'ADMIN' } as any);
    expect(invite).toContain('/?org=');
    db.data.user.push({ id: 'u-late', email: 'late@free.example', providerName: 'LOCAL', deletedAt: null });
    await repository.addUserToOrg('u-late', 'invite-2', 'org-free', 'ADMIN');
    expect(roleOf('late@free.example', 'org-free')).toBe('ADMIN');
    await service.deleteTeamMember(as('ADMIN', 'org-free'), 'u-late');
    expect(roleOf('late@free.example', 'org-free')).toBeUndefined();
  });
});

// The key acts as the whole workspace, so in a location it is the owner's alone. An unlinked one keeps its admins too.
describe('the API key of a location workspace', () => {
  const self = (org: any) =>
    UsersController.prototype.getSelf.call({}, { id: 'u' } as any, org, { cookies: {}, headers: {} } as any);
  const rotate = (org: any, calls: string[]) =>
    UsersController.prototype.rotateApiKey.call(
      { _orgService: { updateApiKey: async (id: string) => calls.push(id) } },
      org
    );
  const approve = (org: any, made: any[]) =>
    OAuthAuthorizedController.prototype.approveOrDeny.call(
      {
        _oauthService: {
          validateAuthorizationRequest: async () => ({ id: 'app-1', redirectUrl: 'https://app.example/cb' }),
          createAuthorizationCode: async (...a: any[]) => {
            made.push(a);
            return 'code';
          },
          pkceBinding: () => undefined,
        },
      },
      { client_id: 'c', action: 'approve' } as any,
      { id: 'u' } as any,
      org
    );
  const ws = (role: string, franchiseId: string | null) =>
    ({ id: 'org-a', apiKey: 'the-key', franchiseId, users: [{ role }] }) as any;

  it.each(['USER', 'ADMIN'])('a %s of a location reads no key, rotates nothing and approves no app', async (role) => {
    const calls: any[] = [];
    expect((await self(ws(role, 'fr'))).publicApi).toBe('');
    await expect(rotate(ws(role, 'fr'), calls)).rejects.toMatchObject({ status: 403 });
    await expect(approve(ws(role, 'fr'), calls)).rejects.toMatchObject({ status: 403 });
    expect(calls).toEqual([]);
  });

  it('the owner of a location does all three', async () => {
    const calls: any[] = [];
    expect((await self(ws('SUPERADMIN', 'fr'))).publicApi).toBe('the-key');
    await rotate(ws('SUPERADMIN', 'fr'), calls);
    await approve(ws('SUPERADMIN', 'fr'), calls);
    expect(calls).toHaveLength(2);
  });

  it('a workspace with no franchise keeps its admins, and a plain member approves no app', async () => {
    const calls: any[] = [];
    expect((await self(ws('ADMIN', null))).publicApi).toBe('the-key');
    expect((await self(ws('USER', null))).publicApi).toBe('');
    // who may rotate is the route's policy, not the method's: see services/auth/permissions/role.checks.spec.ts
    await rotate(ws('ADMIN', null), calls);
    await approve(ws('ADMIN', null), calls);
    await expect(approve(ws('USER', null), calls)).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveLength(2);
  });

  it('a token a location member approved earlier stops acting; the owner token and an unlinked admin one act', async () => {
    // the repository hands back only the workspace's current admins and owner, none of them disabled
    const users = [{ userId: 'owner', role: 'SUPERADMIN' }, { userId: 'admin', role: 'ADMIN' }];
    const found = (franchiseId: string | null, userId: string) => {
      const authorization = { userId, organization: { franchiseId, users } };
      return new OAuthService({ findByAccessToken: async () => authorization } as any).getOrgByOAuthToken('pos_x');
    };
    process.env.JWT_SECRET = 'jwt-secret-for-tests';
    expect(await found('fr', 'payer')).toBeNull();
    expect(await found('fr', 'owner')).not.toBeNull();
    expect(await found('fr', 'admin')).toBeNull();
    expect(await found(null, 'owner')).not.toBeNull();
    expect(await found(null, 'admin')).not.toBeNull();
    expect(await found(null, 'payer')).toBeNull();
  });
});

describe('the module and the schema', () => {
  const root = join(__dirname, '..', '..', '..', '..', '..');
  const schema = readFileSync(join(root, 'libraries/nestjs-libraries/src/database/prisma/schema.prisma'), 'utf8');

  it('registers the controller outside the per organization middleware', () => {
    const source = readFileSync(join(__dirname, '..', 'public.api.module.ts'), 'utf8');
    expect(source).toContain('ProvisioningController, FranchiseController');
    expect(/const authenticatedController\s*=\s*\[([^\]]*)\]/.exec(source)![1]).not.toContain('Franchise');
  });

  // a boot's db push must take the change with no flag: new columns on Organization are optional and not unique
  it('adds only optional, non unique columns to Organization', () => {
    const lines = /model Organization \{([\s\S]*?)\n\}/.exec(schema)![1].split('\n').filter((l) => /^\s+franchise\w*\s/.test(l));
    expect(lines).toHaveLength(6);
    for (const line of lines) {
      expect(line).toMatch(/^\s+\w+\s+\w+\?/);
      expect(line).not.toContain('@unique');
    }
  });
});
