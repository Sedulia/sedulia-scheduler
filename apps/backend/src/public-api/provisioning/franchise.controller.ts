import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Param,
  Put,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { ProvisioningTokenGuard } from '@gitroom/backend/public-api/provisioning/provisioning.token.guard';
import { FranchiseRepository } from '@gitroom/backend/public-api/provisioning/franchise.repository';
import { FranchiseService } from '@gitroom/backend/public-api/provisioning/franchise.service';

const REF = /^[0-9a-f]{32}$/;
const NAME = /^[a-z0-9][a-z0-9_]{1,40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SETTINGS = ['locationNeedsFranchisor', 'franchisorNeedsLocation', 'locationMayPost'] as const;

// The provisioning token and nothing else. A caller with a session or a workspace's API key is told it may not
// (403), and the routes do not exist (404) while the token is blank.
export class FranchiseKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    try {
      return new ProvisioningTokenGuard().canActivate(context);
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw new ForbiddenException();
      }
      throw err;
    }
  }
}

const object = (body: unknown): Record<string, unknown> =>
  body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};

const ref = (value: unknown) => {
  if (typeof value !== 'string' || !REF.test(value)) {
    throw new BadRequestException('externalRef must be 32 lower case hex characters');
  }
  return value;
};

const address = (value: unknown) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL.test(email)) {
    throw new BadRequestException('email must be an email address');
  }
  return email;
};

// Only the three settings are read; an override may also be null, which hands the question back to the franchise.
const settings = (body: unknown, nullable: boolean) => {
  const given = object(body);
  const out: Record<string, boolean | null> = {};
  for (const key of SETTINGS) {
    if (given[key] === undefined) {
      continue;
    }
    if (typeof given[key] !== 'boolean' && !(nullable && given[key] === null)) {
      throw new BadRequestException(`${key} must be true or false`);
    }
    out[key] = given[key] as boolean | null;
  }
  if (!Object.keys(out).length) {
    throw new BadRequestException(`give at least one of ${SETTINGS.join(', ')}`);
  }
  return out;
};

// A franchise and its location workspaces. Like the workspace routes these act above any organization, so they are
// not in authenticatedController. No other route writes any of it.
@ApiExcludeController()
@Controller('/public/v1/provisioning')
@UseGuards(FranchiseKeyGuard)
export class FranchiseController {
  private _franchises: FranchiseService;

  constructor(
    prisma: PrismaRepository<'franchise' | 'franchiseApprover' | 'organization' | 'user' | 'userOrganization'>,
    transaction: PrismaTransaction,
    email: EmailService
  ) {
    this._franchises = new FranchiseService(new FranchiseRepository(prisma, transaction), email);
  }

  @Put('/franchises/:externalRef')
  async ensureFranchise(
    @Param('externalRef') externalRef: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response
  ) {
    const { name, ownerEmail } = object(body);
    if (typeof name !== 'string' || !NAME.test(name)) {
      throw new BadRequestException('name must match ^[a-z0-9][a-z0-9_]{1,40}$');
    }
    const franchise = await this._franchises.ensureFranchise(ref(externalRef), name, address(ownerEmail));
    res.status(franchise.created ? 201 : 200);
    return franchise;
  }

  @Put('/franchises/:externalRef/settings')
  setSettings(@Param('externalRef') externalRef: string, @Body() body: unknown) {
    return this._franchises.setSettings(ref(externalRef), settings(body, false) as Record<string, boolean>);
  }

  @Put('/franchises/:externalRef/workspaces/:workspaceRef')
  async linkWorkspace(
    @Param('externalRef') externalRef: string,
    @Param('workspaceRef') workspaceRef: string,
    @Res({ passthrough: true }) res: Response
  ) {
    const link = await this._franchises.linkWorkspace(ref(externalRef), ref(workspaceRef));
    res.status(link.created ? 201 : 200);
    return link;
  }

  @Put('/franchises/:externalRef/workspaces/:workspaceRef/settings')
  setOverrides(
    @Param('externalRef') externalRef: string,
    @Param('workspaceRef') workspaceRef: string,
    @Body() body: unknown
  ) {
    return this._franchises.setOverrides(ref(externalRef), ref(workspaceRef), settings(body, true));
  }

  @Put('/franchises/:externalRef/workspaces/:workspaceRef/approver')
  setLocationApprover(
    @Param('externalRef') externalRef: string,
    @Param('workspaceRef') workspaceRef: string,
    @Body() body: unknown
  ) {
    return this._franchises.setLocationApprover(ref(externalRef), ref(workspaceRef), address(object(body).email));
  }

  @Put('/franchises/:externalRef/approvers')
  async addApprover(
    @Param('externalRef') externalRef: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response
  ) {
    const approver = await this._franchises.addApprover(ref(externalRef), address(object(body).email));
    res.status(approver.created ? 201 : 200);
    return approver;
  }

  @Delete('/franchises/:externalRef/approvers')
  removeApprover(@Param('externalRef') externalRef: string, @Body() body: unknown) {
    return this._franchises.removeApprover(ref(externalRef), address(object(body).email));
  }

  // never an owner: the owner route and the franchise link are the only ways to make one
  @Put('/workspaces/:externalRef/members')
  async addMember(
    @Param('externalRef') externalRef: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response
  ) {
    const { email, role } = object(body);
    if (role !== 'USER' && role !== 'ADMIN') {
      throw new BadRequestException('role must be USER or ADMIN');
    }
    const member = await this._franchises.addMember(ref(externalRef), address(email), role);
    res.status(member.created ? 201 : 200);
    return member;
  }
}
