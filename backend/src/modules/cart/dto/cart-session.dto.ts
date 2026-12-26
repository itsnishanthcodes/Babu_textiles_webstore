import { ArrayMaxSize, IsArray, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CART_LINES_MESSAGE, CartItemDto, MAX_CART_LINES } from './calculate-cart.dto';

export class SaveCartSessionDto {
  @IsString()
  @MaxLength(100)
  sessionId: string;

  @IsArray()
  @ArrayMaxSize(MAX_CART_LINES, { message: CART_LINES_MESSAGE })
  @ValidateNested({ each: true })
  @Type(() => CartItemDto)
  items: CartItemDto[];

  @IsOptional()
  @IsString()
  customerEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  couponCode?: string;
}

export class MergeCartSessionDto {
  @IsString()
  @MaxLength(100)
  guestSessionId: string;

  /** Ignored: the email comes from the authenticated customer. Kept for client compatibility. */
  @IsOptional()
  @IsString()
  customerEmail?: string;
}
