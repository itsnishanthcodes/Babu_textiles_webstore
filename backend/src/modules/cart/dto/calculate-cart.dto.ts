import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/** Limits that keep one request from tying up the server or the whole stock. */
export const MAX_UNITS_PER_LINE = 20;
export const MAX_CART_LINES = 50;
export const CART_LINES_MESSAGE = `A bag can hold up to ${MAX_CART_LINES} different items.`;

export class CartItemDto {
  @IsString()
  @MaxLength(100)
  productId: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  variantId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  sku?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  price?: number;

  @IsOptional()
  @IsNumber()
  originalPrice?: number;

  @IsInt({ message: 'Quantity must be a whole number.' })
  @Min(1, { message: 'Quantity must be at least 1.' })
  @Max(MAX_UNITS_PER_LINE, { message: `You can order up to ${MAX_UNITS_PER_LINE} of each item online.` })
  quantity: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  size?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  color?: string;

  @IsOptional()
  @IsString()
  image?: string;
}

export class CalculateCartDto {
  @IsArray()
  @ArrayMaxSize(MAX_CART_LINES, { message: CART_LINES_MESSAGE })
  @ValidateNested({ each: true })
  @Type(() => CartItemDto)
  items: CartItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(50)
  couponCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  pincode?: string;

  @IsOptional()
  @IsString()
  paymentMethod?: 'razorpay' | 'cod';

  @IsOptional()
  @IsString()
  @MaxLength(254)
  customerEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string;
}
