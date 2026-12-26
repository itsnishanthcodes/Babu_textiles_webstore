import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AdminMessagesController, ContactController } from './contact.controller';
import { ContactService } from './contact.service';

@Module({
  imports: [AdminModule],
  controllers: [ContactController, AdminMessagesController],
  providers: [ContactService],
})
export class ContactModule {}
