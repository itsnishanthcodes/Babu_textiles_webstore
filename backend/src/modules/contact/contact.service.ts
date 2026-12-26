import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { SupabaseService } from '../../services/supabase/supabase.service';
import { EmailService } from '../../services/email/email.service';
import { ContactMessageDto, NewsletterDto } from './dto/contact.dto';

@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly emailService: EmailService,
  ) {}

  /** Succeeds only when the shop really has the message: saved for the admin panel, emailed, or both. */
  async sendMessage(dto: ContactMessageDto): Promise<{ success: true }> {
    const [saved, emailed] = await Promise.all([
      this.save('message', dto),
      this.emailService.sendToStore(
        `Website message from ${dto.name}`,
        `Name: ${dto.name}\nPhone: ${dto.phone}\nEmail: ${dto.email || 'not given'}\n\n${dto.message}`,
        dto.email,
      ),
    ]);
    return this.confirm(saved || emailed);
  }

  async joinNewsletter(dto: NewsletterDto): Promise<{ success: true }> {
    const saved = await this.save('newsletter', dto);
    return this.confirm(
      saved || (await this.emailService.sendToStore('Newsletter sign-up', `${dto.email} joined the newsletter.`, dto.email)),
    );
  }

  async list() {
    const res = await this.supabaseService.query<any>(
      `SELECT id::text, kind, name, phone, email, message, handled, created_at AS "createdAt"
       FROM contact_messages ORDER BY created_at DESC LIMIT 500`,
    );
    return res.rows;
  }

  async setHandled(id: string, handled: boolean) {
    const res = await this.supabaseService.query<any>(
      `UPDATE contact_messages SET handled = $2 WHERE id::text = $1 RETURNING id`,
      [id, handled],
    );
    if (res.rows.length === 0) throw new NotFoundException('Message not found.');
    return { success: true };
  }

  private confirm(delivered: boolean): { success: true } {
    if (!delivered) throw new ServiceUnavailableException('We could not send this right now. Please call us instead.');
    return { success: true };
  }

  private async save(kind: 'message' | 'newsletter', dto: Partial<ContactMessageDto>): Promise<boolean> {
    if (!this.supabaseService.isPgConnected()) return false;
    try {
      await this.supabaseService.query(
        `INSERT INTO contact_messages (kind, name, phone, email, message)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING`,
        [kind, dto.name || null, dto.phone || null, dto.email || null, dto.message || null],
      );
      return true;
    } catch (err) {
      this.logger.error(`Could not save a ${kind} (has migration 015 been run?): ${err.message}`);
      return false;
    }
  }
}
