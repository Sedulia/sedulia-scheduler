import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import dayjs from 'dayjs';
import { signResetToken } from '@gitroom/backend/services/auth/reset.token';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import {
  FranchiseRepository,
  FranchiseSettings,
  Role,
  WorkspaceOverrides,
} from '@gitroom/backend/public-api/provisioning/franchise.repository';

type Franchise = NonNullable<Awaited<ReturnType<FranchiseRepository['findFranchise']>>>;

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === 'P2002';

// Every call is idempotent on the external refs and the address: a repeat finishes whatever an earlier call left
// half done and mails nothing again. No password, link or token is ever in a response.
export class FranchiseService {
  constructor(
    private _repository: FranchiseRepository,
    private _email: EmailService
  ) {}

  async ensureFranchise(externalRef: string, name: string, ownerEmail: string) {
    let franchise = await this._repository.findFranchise(externalRef);
    let created = false;
    if (!franchise) {
      try {
        franchise = await this._repository.createFranchise(externalRef, name, ownerEmail);
        created = true;
      } catch (err) {
        if (!isUniqueViolation(err)) {
          throw err;
        }
        franchise = await this.franchise(externalRef);
      }
    }
    if (franchise.ownerEmail !== ownerEmail) {
      // The message never repeats the stored address.
      throw new ConflictException('franchise_owner_differs');
    }
    return { ...this.answer(franchise), created };
  }

  async setSettings(externalRef: string, settings: FranchiseSettings) {
    const franchise = await this.franchise(externalRef);
    await this._repository.setSettings(franchise.id, settings);
    return this.answer({ ...franchise, ...settings });
  }

  async linkWorkspace(externalRef: string, workspaceRef: string) {
    const franchise = await this.franchise(externalRef);
    const workspace = await this.workspace(workspaceRef);
    if (workspace.franchiseId && workspace.franchiseId !== franchise.id) {
      throw new ConflictException('workspace_in_other_franchise');
    }
    // refused before anything is written when the franchisor's sign in could not be mailed
    await this.assertCanMake(franchise.ownerEmail);

    let created = false;
    if (!workspace.franchiseId) {
      created = await this._repository.claimWorkspace(workspace.id, franchise.id);
      if (!created && (await this.workspace(workspaceRef)).franchiseId !== franchise.id) {
        throw new ConflictException('workspace_in_other_franchise');
      }
    }

    // whoever paid for the workspace, the franchisor's address owns it
    const owner = await this.ensureUser(franchise.ownerEmail);
    await this._repository.makeOnlyOwner(workspace.id, owner.id);
    await this._repository.ensureMemberships(await this._repository.approverIds(franchise.id), [workspace.id]);
    if (owner.created) {
      await this.sendSetPassword(franchise.ownerEmail, owner.id, `You own the ${franchise.name} location workspaces.`);
    }
    return { externalRef, workspaceRef, ownerEmail: franchise.ownerEmail, created };
  }

  async setOverrides(externalRef: string, workspaceRef: string, overrides: WorkspaceOverrides) {
    const { workspace } = await this.location(externalRef, workspaceRef);
    await this._repository.setOverrides(workspace.id, overrides);
    return { externalRef, workspaceRef, overrides };
  }

  async setLocationApprover(externalRef: string, workspaceRef: string, email: string) {
    const { franchise, workspace } = await this.location(externalRef, workspaceRef);
    await this.assertCanMake(email);
    const user = await this.ensureUser(email);
    await this._repository.ensureMemberships([user.id], [workspace.id]);
    await this._repository.setLocationApprover(workspace.id, user.id);
    if (user.created) {
      await this.sendSetPassword(email, user.id, `You approve posts for a ${franchise.name} location.`);
    }
    return { externalRef, workspaceRef, email };
  }

  // One call, whatever the number of locations: one membership in each and one mail.
  async addApprover(externalRef: string, email: string) {
    const franchise = await this.franchise(externalRef);
    const known = await this._repository.findUserByEmail(email);
    if (!known || !(await this._repository.approverIds(franchise.id)).includes(known.id)) {
      this.assertMail();
    }
    const user = await this.ensureUser(email);
    // the record is written before the locations are read, so a workspace linked at the same moment is not missed
    const created = await this._repository.addApprover(franchise.id, user.id);
    await this._repository.ensureMemberships([user.id], await this._repository.locationIds(franchise.id));
    if (created) {
      const text = `You are now an approver for ${franchise.name}.`;
      if (user.created) {
        await this.sendSetPassword(email, user.id, text);
      } else {
        await this.send(
          email,
          `You are an approver for ${franchise.name}`,
          `${text}<br /><a href="${process.env.FRONTEND_URL}">Sign in</a> to see its locations.`
        );
      }
    }
    return { externalRef, email, created };
  }

  async removeApprover(externalRef: string, email: string) {
    const franchise = await this.franchise(externalRef);
    const user = await this._repository.findUserByEmail(email);
    const result = user ? await this._repository.removeApprover(franchise.id, user.id) : 'absent';
    if (result === 'last') {
      throw new ConflictException('last_approver');
    }
    return { externalRef, email, removed: result === 'removed' };
  }

  async addMember(workspaceRef: string, email: string, role: Role) {
    const workspace = await this.workspace(workspaceRef);
    if (workspace.franchiseId && role !== 'USER') {
      throw new ConflictException('location_members_are_users');
    }
    await this.assertCanMake(email);
    const user = await this.ensureUser(email);
    const created = (await this._repository.ensureMemberships([user.id], [workspace.id], role)) === 1;
    if (!created && (await this._repository.findMembership(user.id, workspace.id))?.role !== role) {
      throw new ConflictException('member_exists');
    }
    if (user.created) {
      await this.sendSetPassword(email, user.id, 'You were added to a Sedulia Social workspace.');
    }
    return { workspaceRef, email, role, created };
  }

  private answer(franchise: Franchise) {
    const { externalRef, name, ownerEmail, locationNeedsFranchisor, franchisorNeedsLocation, locationMayPost } = franchise;
    return {
      externalRef,
      name,
      ownerEmail,
      settings: { locationNeedsFranchisor, franchisorNeedsLocation, locationMayPost },
    };
  }

  private async franchise(externalRef: string) {
    const franchise = await this._repository.findFranchise(externalRef);
    if (!franchise) {
      throw new NotFoundException('franchise_not_found');
    }
    return franchise;
  }

  private async workspace(externalRef: string) {
    const workspace = await this._repository.findWorkspace(externalRef);
    if (!workspace) {
      throw new NotFoundException('workspace_not_found');
    }
    if (workspace.deletedAt) {
      throw new ConflictException('workspace_closed');
    }
    return workspace;
  }

  private async location(externalRef: string, workspaceRef: string) {
    const franchise = await this.franchise(externalRef);
    const workspace = await this.workspace(workspaceRef);
    if (workspace.franchiseId !== franchise.id) {
      throw new ConflictException('workspace_not_linked');
    }
    return { franchise, workspace };
  }

  private assertMail() {
    if (!this._email.hasProvider() || !process.env.EMAIL_FROM_ADDRESS || !process.env.EMAIL_FROM_NAME) {
      throw new ServiceUnavailableException('email_not_configured');
    }
  }

  private async assertCanMake(email: string) {
    if (!(await this._repository.findUserByEmail(email))) {
      this.assertMail();
    }
  }

  private async ensureUser(email: string): Promise<{ id: string; created: boolean }> {
    const known = await this._repository.findUserByEmail(email);
    if (known) {
      return { id: known.id, created: false };
    }
    try {
      return { id: (await this._repository.createUser(email)).id, created: true };
    } catch (err) {
      const winner = isUniqueViolation(err) ? await this._repository.findUserByEmail(email) : null;
      if (!winner) {
        throw err;
      }
      return { id: winner.id, created: false };
    }
  }

  private async sendSetPassword(email: string, userId: string, why: string) {
    // The same one use, seven day reset link the workspace owner gets.
    const reset = signResetToken({ id: userId, password: '' }, dayjs().add(7, 'day').format('YYYY-MM-DD HH:mm:ss'));
    await this.send(
      email,
      'Set your Sedulia Social password',
      `${why} <br />Click <a href="${process.env.FRONTEND_URL}/auth/forgot/${reset}">here</a> to choose your password.<br />The link works for 7 days. After that, use Forgot Password on the sign in page.`
    );
  }

  private send(email: string, subject: string, html: string) {
    return this._email.sendEmailSync(email, subject, html);
  }
}
