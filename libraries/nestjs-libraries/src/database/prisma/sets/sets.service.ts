import { Injectable } from '@nestjs/common';
import { SetsRepository } from '@gitroom/nestjs-libraries/database/prisma/sets/sets.repository';
import { stripTikTokChoicesFromSet } from '@gitroom/nestjs-libraries/integrations/tiktok.owner.guard';
import { SetsDto } from '@gitroom/nestjs-libraries/dtos/sets/sets.dto';

@Injectable()
export class SetsService {
  constructor(private _setsRepository: SetsRepository) {}

  getTotal(orgId: string) {
    return this._setsRepository.getTotal(orgId);
  }

  getSets(orgId: string) {
    return this._setsRepository.getSets(orgId);
  }

  createSet(orgId: string, body: SetsDto) {
    return this._setsRepository.createSet(orgId, {
      ...body,
      // a set never carries a TikTok owner's choices (privacy, interactions, disclosure, consent)
      content: stripTikTokChoicesFromSet(body.content),
    });
  }

  deleteSet(orgId: string, id: string) {
    return this._setsRepository.deleteSet(orgId, id);
  }
} 