import { Body, Controller, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../admin/admin-auth.guard';
import { ContactService } from './contact.service';
import { ContactMessageDto, MessageHandledDto, NewsletterDto } from './dto/contact.dto';

@Controller('contact')
export class ContactController {
  constructor(private readonly contactService: ContactService) {}

  @Post()
  @HttpCode(200)
  async sendMessage(@Body() dto: ContactMessageDto) {
    return this.contactService.sendMessage(dto);
  }

  @Post('newsletter')
  @HttpCode(200)
  async joinNewsletter(@Body() dto: NewsletterDto) {
    return this.contactService.joinNewsletter(dto);
  }
}

@Controller('admin/messages')
@UseGuards(AdminAuthGuard)
export class AdminMessagesController {
  constructor(private readonly contactService: ContactService) {}

  @Get()
  async list() {
    return this.contactService.list();
  }

  @Patch(':id')
  async setHandled(@Param('id') id: string, @Body() dto: MessageHandledDto) {
    return this.contactService.setHandled(id, dto.handled);
  }
}
