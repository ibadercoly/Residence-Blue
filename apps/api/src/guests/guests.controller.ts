import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { hasSpecialPermission } from '@residence-blue/shared';
import { Acces } from '../common/decorators/acces.decorator';
import { maskAmountsInPayload } from '../common/utils/mask-amounts.util';
import {
  CheckDuplicateQueryDto,
  CreateGuestDto,
  ListGuestsQueryDto,
  ListGuestStaysQueryDto,
  SearchGuestsQueryDto,
  UpdateGuestDto,
} from './dto/guest.dto';
import { GuestsService } from './guests.service';

@Controller('guests')
export class GuestsController {
  constructor(private readonly guestsService: GuestsService) {}

  private maybeMask<T>(req: Request, payload: T): T {
    const user = (req as any)?.user;
    return hasSpecialPermission(user, 'voir_montants')
      ? payload
      : maskAmountsInPayload(payload);
  }

  @Get()
  @Acces('clients', 'LECTURE')
  async findAll(@Query() query: ListGuestsQueryDto, @Req() req: Request) {
    const res = await this.guestsService.findAll(query);
    return this.maybeMask(req, res);
  }

  @Get('search')
  @Acces('clients', 'LECTURE')
  async searchQuick(@Query() query: SearchGuestsQueryDto) {
    return this.guestsService.searchQuick(query);
  }

  @Get('check-duplicate')
  @Acces('clients', 'LECTURE')
  async checkDuplicate(@Query() query: CheckDuplicateQueryDto, @Req() req: Request) {
    const user = (req as any)?.user;
    return this.guestsService.checkDuplicate(query, {
      role: user?.role,
      userId: user?.id,
      ip: req.ip || req.socket?.remoteAddress || undefined,
    });
  }

  @Get(':id')
  @Acces('clients', 'LECTURE')
  async findOne(@Param('id') id: string, @Req() req: Request) {
    const res = await this.guestsService.findOne(id);
    return this.maybeMask(req, res);
  }

  @Get(':id/stays')
  @Acces('clients', 'LECTURE')
  async listStays(
    @Param('id') id: string,
    @Query() query: ListGuestStaysQueryDto,
    @Req() req: Request,
  ) {
    const res = await this.guestsService.listStays(id, query);
    return this.maybeMask(req, res);
  }

  @Post()
  @Acces('clients', 'ECRITURE')
  async create(@Body() dto: CreateGuestDto, @Req() req: Request) {
    const user = (req as any).user as { id?: string; role: string };
    const res = await this.guestsService.create(dto, user.role, user.id, req.ip);
    return this.maybeMask(req, res);
  }

  @Patch(':id')
  @Acces('clients', 'ECRITURE')
  async update(@Param('id') id: string, @Body() dto: UpdateGuestDto, @Req() req: Request) {
    const user = (req as any).user as { id?: string; role: string };
    const res = await this.guestsService.update(id, dto, user.role, user.id, req.ip);
    return this.maybeMask(req, res);
  }

  @Post(':id/reveal-document')
  @Acces('clients', 'ECRITURE')
  @HttpCode(HttpStatus.OK)
  async revealDocument(@Param('id') id: string, @Req() req: Request) {
    const user = (req as any).user as { id?: string; role: string };
    return this.guestsService.revealDocument(id, user.role, user.id, req.ip);
  }

  @Delete(':id')
  @Acces({ directorOnly: true })
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string, @Req() req: Request) {
    const user = (req as any).user as { id?: string; role: string };
    return this.guestsService.remove(id, user.role, user.id, req.ip);
  }
}
