import { Controller, Get, Param, Query } from '@nestjs/common';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { ApiTags } from '@nestjs/swagger';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import {
  tiktokTokenUsable,
  fetchTiktokAccount,
  fetchTiktokVideos,
} from '@gitroom/nestjs-libraries/integrations/tiktok.account';
import dayjs from 'dayjs';

@ApiTags('Analytics')
@Controller('/analytics')
export class AnalyticsController {
  constructor(
    private _integrationService: IntegrationService,
    private _postsService: PostsService
  ) {}

  // the TikTok account card (user.info.basic, profile, stats) and the
  // per video results (video.list, video.query). Read only; the
  // developers.tiktok.com provider only.
  @Get('/tiktok/:integration')
  async getTiktokAccount(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string
  ) {
    const found = await this._integrationService.getIntegrationById(
      org.id,
      integration
    );
    if (!found || found.providerIdentifier !== 'tiktok') {
      return { account: null, videos: [] };
    }
    // Never refreshes here: the page's own analytics request does (TikTok
    // rotates the refresh token, so two concurrent refreshes would revoke the
    // channel). The card asks again while `pending` is true.
    if (!tiktokTokenUsable(found.token, found.tokenExpiration)) {
      return { account: null, videos: [], pending: true };
    }
    const token = found.token;
    try {
      const [account, videos] = await Promise.all([
        fetchTiktokAccount(token),
        fetchTiktokVideos(token),
      ]);
      return { account, videos };
    } catch {
      return { account: null, videos: [] };
    }
  }

  @Get('/:integration')
  async getIntegration(
    @GetOrgFromRequest() org: Organization,
    @Param('integration') integration: string,
    @Query('date') date: string
  ) {
    return this._integrationService.checkAnalytics(org, integration, date);
  }

  @Get('/post/:postId')
  async getPostAnalytics(
    @GetOrgFromRequest() org: Organization,
    @Param('postId') postId: string,
    @Query('date') date: string
  ) {
    return this._postsService.checkPostAnalytics(org.id, postId, +date);
  }
}
