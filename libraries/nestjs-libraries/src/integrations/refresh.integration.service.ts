import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { Integration } from '@prisma/client';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import {
  AuthTokenDetails,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { TemporalService } from 'nestjs-temporal-core';
import { timer } from '@gitroom/helpers/utils/timer';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';

@Injectable()
export class RefreshIntegrationService {
  constructor(
    private _integrationManager: IntegrationManager,
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _temporalService: TemporalService,
    private _integrationRepository: IntegrationRepository
  ) {}
  async refresh(integration: Integration, cause = ''): Promise<false | AuthTokenDetails> {
    return this.runRefresh(integration, cause, false);
  }

  // For a read (analytics, a post's content or link): a refresh that works is stored like any other,
  // and one that fails writes nothing and mails no one. Some networks cannot refresh at all while
  // their stored token still publishes, so only a send may decide that a channel needs a reconnect.
  async refreshForRead(integration: Integration): Promise<false | AuthTokenDetails> {
    return this.runRefresh(integration, '', true);
  }

  // The token a read goes on with, or false when it has none. A refresh that fails on an expired
  // channel falls back to the stored token: a token the network cannot refresh may still read. A forced
  // refresh means the network just refused that token, so there is nothing to fall back to.
  async tokenForRead(integration: Integration, forced: boolean): Promise<string | false> {
    const refreshed = await this.refreshForRead(integration);
    if (!refreshed) {
      const usable =
        !forced && !integration.refreshNeeded && !integration.deletedAt;
      return (usable && integration.token) || false;
    }

    if (
      this._integrationManager.getSocialIntegration(integration.providerIdentifier)
        .refreshWait
    ) {
      await timer(10000);
    }

    return refreshed.accessToken;
  }

  private async runRefresh(
    integration: Integration,
    cause: string,
    forRead: boolean
  ): Promise<false | AuthTokenDetails> {
    const socialProvider = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );

    const refresh = await this.refreshProcess(
      integration,
      socialProvider,
      cause,
      forRead
    );

    // the step after a refresh can answer with no token: a read stores nothing then
    if (!refresh || (forRead && !refresh.accessToken)) {
      return false as const;
    }

    // Retention rule: a conditional write. A refresh that lands after the channel was deleted
    // or disconnected writes nothing, so it never clears deletedAt or refreshNeeded and never puts a token
    // back. The channel's name and picture are not rewritten by a refresh, so no picture copy is made.
    const written = await this._integrationRepository.writeRefreshedTokens(
      integration,
      !!socialProvider.oneTimeToken,
      refresh
    );
    if (!written) {
      return false as const;
    }

    return refresh;
  }

  public async setBetweenSteps(integration: Integration, cause = '') {
    await this._integrationService.setBetweenRefreshSteps(integration.id);
    await this._integrationService.informAboutRefreshError(
      integration.organizationId,
      integration,
      cause
    );
  }

  public async startRefreshWorkflow(orgId: string, id: string, integration: SocialProvider) {
    if (!integration.refreshCron) {
      return false;
    }

    return this._temporalService.client
      .getRawClient()
      ?.workflow.start(`refreshTokenWorkflow`, {
        workflowId: `refresh_${id}`,
        args: [{integrationId: id, organizationId: orgId}],
        taskQueue: 'main',
        workflowIdConflictPolicy: 'TERMINATE_EXISTING',
      });
  }

  private async refreshProcess(
    integration: Integration,
    socialProvider: SocialProvider,
    cause = '',
    forRead = false
  ): Promise<AuthTokenDetails | false> {
    let refreshError: any = undefined;
    const refresh: false | AuthTokenDetails = await socialProvider
      .refreshToken(integration.refreshToken)
      .catch((err) => {
        refreshError = err;
        return false as const;
      });

    if (!refresh || !refresh.accessToken) {
      if (refreshError) {
        console.error(
          `Could not refresh ${integration.providerIdentifier} integration ${integration.id}`,
          refreshError?.response?.data || refreshError?.message || refreshError
        );
      }

      if (forRead) {
        return false;
      }

      // informAboutRefreshError (with the failure cause) already notifies
      // the user, and refreshNeeded sets the same flag disconnectChannel
      // would — calling disconnectChannel here sent a second, cause-less
      // copy of the same email for every failed refresh.
      await this._integrationService.refreshNeeded(
        integration.organizationId,
        integration.id
      );

      await this._integrationService.informAboutRefreshError(
        integration.organizationId,
        integration,
        socialProvider.refreshErrorMessage?.(refreshError) || cause
      );

      return false;
    }

    if (
      !socialProvider.reConnect ||
      integration.rootInternalId === integration.internalId
    ) {
      return refresh;
    }

    let reConnect;
    try {
      reConnect = await socialProvider.reConnect(
        integration.rootInternalId,
        integration.internalId,
        refresh.accessToken
      );
    } catch (err: any) {
      console.error(
        `Could not reconnect ${integration.providerIdentifier} integration ${integration.id} after a successful token refresh`,
        err?.response?.data || err?.message || err
      );
      if (forRead) {
        return false;
      }
      throw err;
    }

    return {
      ...refresh,
      ...reConnect,
    };
  }
}
