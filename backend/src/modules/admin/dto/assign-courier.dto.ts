import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Matches } from 'class-validator';

/** The number the courier issued when the parcel was booked. It is never generated here. */
function IsTrackingNumber() {
  const trim = Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : value));
  const check = Matches(/^[A-Z0-9-]{6,40}$/, {
    message: 'Enter the tracking number (AWB) from your courier: 6 to 40 letters and digits.',
  });
  return (target: object, key: string) => {
    trim(target, key);
    check(target, key);
  };
}

export class AssignCourierDto {
  @IsEnum(['Shiprocket', 'Delhivery'])
  @IsNotEmpty()
  courier: 'Shiprocket' | 'Delhivery';

  @IsTrackingNumber()
  awbNumber: string;
}

export class UpdateOrderStatusDto {
  @IsEnum(['created', 'confirmed', 'dispatched', 'delivered', 'cancelled'])
  @IsNotEmpty()
  status: 'created' | 'confirmed' | 'dispatched' | 'delivered' | 'cancelled';
}

export class FulfillOrderDto {
  @IsString()
  @IsNotEmpty()
  orderNumber: string;

  @IsEnum(['Shiprocket', 'Delhivery'])
  @IsOptional()
  courier?: 'Shiprocket' | 'Delhivery';

  @IsTrackingNumber()
  awbNumber: string;

  @IsNumber()
  @IsOptional()
  weightGrams?: number;

  @IsNumber()
  @IsOptional()
  length?: number;

  @IsNumber()
  @IsOptional()
  breadth?: number;

  @IsNumber()
  @IsOptional()
  height?: number;

  @IsString()
  @IsOptional()
  pickupDate?: string;

  @IsString()
  @IsOptional()
  pickupSlot?: string;
}

export class SchedulePickupDto {
  @IsString()
  @IsNotEmpty()
  pickupDate: string;

  @IsString()
  @IsNotEmpty()
  pickupSlot: string;
}

export class UpdateShipmentStatusDto {
  @IsEnum(['manifested', 'pickup_scheduled', 'in_transit', 'out_for_delivery', 'delivered', 'rto', 'cancelled'])
  @IsNotEmpty()
  status: 'manifested' | 'pickup_scheduled' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'rto' | 'cancelled';
}

