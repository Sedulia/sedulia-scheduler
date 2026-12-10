import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';

export type Role = 'USER' | 'ADMIN';

export interface FranchiseSettings {
  locationNeedsFranchisor?: boolean;
  franchisorNeedsLocation?: boolean;
  locationMayPost?: boolean;
}

export interface WorkspaceOverrides {
  locationNeedsFranchisor?: boolean | null;
  franchisorNeedsLocation?: boolean | null;
  locationMayPost?: boolean | null;
}

const FRANCHISE = {
  id: true,
  externalRef: true,
  name: true,
  ownerEmail: true,
  locationNeedsFranchisor: true,
  franchisorNeedsLocation: true,
  locationMayPost: true,
} as const;

// Every write to the franchise record, the franchise columns of a workspace and the memberships the record asks for.
// Only the provisioning routes build it.
export class FranchiseRepository {
  constructor(
    private _prisma: PrismaRepository<'franchise' | 'franchiseApprover' | 'organization' | 'user' | 'userOrganization'>,
    private _transaction: PrismaTransaction
  ) {}

  findFranchise(externalRef: string) {
    return this._prisma.model.franchise.findUnique({ where: { externalRef }, select: FRANCHISE });
  }

  createFranchise(externalRef: string, name: string, ownerEmail: string) {
    return this._prisma.model.franchise.create({ data: { externalRef, name, ownerEmail }, select: FRANCHISE });
  }

  setSettings(id: string, settings: FranchiseSettings) {
    return this._prisma.model.franchise.update({ where: { id }, data: settings });
  }

  findWorkspace(externalRef: string) {
    return this._prisma.model.organization.findUnique({
      where: { externalRef },
      select: { id: true, deletedAt: true, franchiseId: true },
    });
  }

  // Takes the workspace only while no franchise holds it, so of two franchises asking at once one gets nothing.
  // The API key changes in the same write: whoever saw the old one before the link holds nothing after it. A repeat
  // does not come here, so the key changes once.
  async claimWorkspace(organizationId: string, franchiseId: string) {
    const { count } = await this._prisma.model.organization.updateMany({
      where: { id: organizationId, franchiseId: null, deletedAt: null },
      data: { franchiseId, apiKey: AuthService.fixedEncryption(makeSecureId(32)) },
    });
    return count === 1;
  }

  async locationIds(franchiseId: string) {
    const rows = await this._prisma.model.organization.findMany({
      where: { franchiseId, deletedAt: null },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  setOverrides(organizationId: string, overrides: WorkspaceOverrides) {
    const { locationNeedsFranchisor, franchisorNeedsLocation, locationMayPost } = overrides;
    return this._prisma.model.organization.update({
      where: { id: organizationId },
      data: {
        franchiseLocationNeedsFranchisor: locationNeedsFranchisor,
        franchiseFranchisorNeedsLocation: franchisorNeedsLocation,
        franchiseLocationMayPost: locationMayPost,
      },
    });
  }

  setLocationApprover(organizationId: string, userId: string) {
    return this._prisma.model.organization.update({
      where: { id: organizationId },
      data: { franchiseApproverId: userId },
    });
  }

  findUserByEmail(email: string) {
    return this._prisma.model.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, providerName: 'LOCAL', deletedAt: null },
      select: { id: true },
    });
  }

  // No password, never a super admin: the mailed link is the only way in.
  createUser(email: string) {
    return this._prisma.model.user.create({
      data: {
        email,
        password: '',
        providerName: 'LOCAL',
        providerId: '',
        isSuperAdmin: false,
        activated: true,
        timezone: 0,
      },
      select: { id: true },
    });
  }

  findMembership(userId: string, organizationId: string) {
    return this._prisma.model.userOrganization.findFirst({
      where: { userId, organizationId },
      select: { id: true, role: true },
    });
  }

  // Adds the memberships that are missing and leaves the role of the ones that are there.
  async ensureMemberships(userIds: string[], organizationIds: string[], role: Role = 'USER') {
    const data = organizationIds.flatMap((organizationId) =>
      userIds.map((userId) => ({ userId, organizationId, role }))
    );
    if (!data.length) {
      return 0;
    }
    await this._prisma.model.userOrganization.updateMany({
      where: { userId: { in: userIds }, organizationId: { in: organizationIds }, disabled: true },
      data: { disabled: false },
    });
    return (await this._prisma.model.userOrganization.createMany({ data, skipDuplicates: true })).count;
  }

  // The one owner of a location. The owner is written first, so the workspace never has none.
  async makeOnlyOwner(organizationId: string, userId: string) {
    await this.ensureMemberships([userId], [organizationId]);
    await this._prisma.model.userOrganization.updateMany({
      where: { organizationId, userId },
      data: { role: 'SUPERADMIN', disabled: false },
    });
    await this._prisma.model.userOrganization.updateMany({
      where: { organizationId, userId: { not: userId }, role: { in: ['SUPERADMIN', 'ADMIN'] } },
      data: { role: 'USER' },
    });
  }

  async approverIds(franchiseId: string) {
    const rows = await this._prisma.model.franchiseApprover.findMany({
      where: { franchiseId },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  async addApprover(franchiseId: string, userId: string) {
    const { count } = await this._prisma.model.franchiseApprover.createMany({
      data: [{ franchiseId, userId }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  // 'last' leaves everything as it was. The write to the franchise row comes first and holds its lock until the
  // transaction ends, so two removals at once cannot both count the other one's approver.
  removeApprover(franchiseId: string, userId: string): Promise<'removed' | 'absent' | 'last'> {
    return this._transaction.model.$transaction(async (tx) => {
      await tx.franchise.update({ where: { id: franchiseId }, data: { updatedAt: new Date() } });
      const approvers = await tx.franchiseApprover.findMany({ where: { franchiseId }, select: { userId: true } });
      if (!approvers.some((a) => a.userId === userId)) {
        return 'absent';
      }
      const others = approvers.map((a) => a.userId).filter((id) => id !== userId);
      // an approver whose account was deleted approves nothing
      const live = await tx.user.count({ where: { id: { in: others }, deletedAt: null } });
      if (!live) {
        return 'last';
      }
      await tx.franchiseApprover.deleteMany({ where: { franchiseId, userId } });
      const locations = await tx.organization.findMany({
        where: { franchiseId },
        select: { id: true, franchiseApproverId: true },
      });
      // the owner's membership stays, and so does the one a location approver holds in its own location
      await tx.userOrganization.deleteMany({
        where: {
          userId,
          role: 'USER',
          organizationId: { in: locations.filter((l) => l.franchiseApproverId !== userId).map((l) => l.id) },
        },
      });
      return 'removed';
    });
  }
}
