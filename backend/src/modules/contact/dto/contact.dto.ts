import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class ContactMessageDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Please enter your name.' })
  @MaxLength(100)
  name: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s()-]/g, '') : value))
  @Matches(/^(\+?91|0)?[6-9]\d{9}$/, { message: 'Please enter a 10-digit mobile number.' })
  phone: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsOptional()
  @IsEmail({}, { message: 'Please check your email address.' })
  @MaxLength(254)
  email?: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Please write a message.' })
  @MaxLength(3000, { message: 'Please keep your message under 3000 characters.' })
  message: string;
}

export class NewsletterDto {
  @Trim()
  @IsEmail({}, { message: 'Please check your email address.' })
  @MaxLength(254)
  email: string;
}

export class MessageHandledDto {
  @IsBoolean()
  handled: boolean;
}
