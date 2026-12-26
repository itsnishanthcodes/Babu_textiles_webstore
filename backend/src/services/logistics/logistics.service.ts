import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface CourierOption {
  courierName: 'Shiprocket' | 'Delhivery';
  serviceType: string;
  estimatedDays: number;
  deliveryDate: string;
  shippingRate: number;
  isCodAvailable: boolean;
}

export interface PincodeCheckResult {
  pincode: string;
  isServiceable: boolean;
  city?: string;
  state?: string;
  estimatedDays?: number;
  estimatedDeliveryDate?: string;
  shippingFee: number;
  isFreeShipping: boolean;
  options: CourierOption[];
}

@Injectable()
export class LogisticsService {
  private readonly logger = new Logger(LogisticsService.name);
  private shiprocketApiKey: string;
  private delhiveryApiKey: string;

  constructor(private readonly configService: ConfigService) {
    this.shiprocketApiKey = this.configService.get<string>('SHIPROCKET_API_KEY') || '';
    this.delhiveryApiKey = this.configService.get<string>('DELHIVERY_API_KEY') || '';

    this.logger.log('Logistics Service initialized (Admin Courier Routing: Shiprocket & Delhivery).');
  }

  /**
   * Check delivery serviceability & ETA for customer without forcing them to choose
   */
  async checkServiceability(pincode: string, cartTotal = 0): Promise<PincodeCheckResult> {
    const isServiceable = /^[1-9][0-9]{5}$/.test(pincode); // Valid Indian 6-digit PIN
    if (!isServiceable) {
      return {
        pincode,
        isServiceable: false,
        shippingFee: 49,
        isFreeShipping: false,
        options: [],
      };
    }

    const firstDigit = parseInt(pincode[0], 10);
    const regionMap: Record<number, { city: string; state: string; daysShiprocket: number; daysDelhivery: number }> = {
      1: { city: 'Delhi / NCR', state: 'Delhi', daysShiprocket: 2, daysDelhivery: 3 },
      2: { city: 'Lucknow', state: 'Uttar Pradesh', daysShiprocket: 3, daysDelhivery: 4 },
      3: { city: 'Jaipur / Ahmedabad', state: 'North-West', daysShiprocket: 3, daysDelhivery: 4 },
      4: { city: 'Mumbai / Pune', state: 'Maharashtra', daysShiprocket: 2, daysDelhivery: 3 },
      5: { city: 'Hyderabad', state: 'Telangana', daysShiprocket: 2, daysDelhivery: 4 },
      6: { city: 'Chennai / Coimbatore / Bengaluru', state: 'South', daysShiprocket: 2, daysDelhivery: 3 },
      7: { city: 'Kolkata', state: 'West Bengal', daysShiprocket: 3, daysDelhivery: 5 },
      8: { city: 'Patna', state: 'Bihar', daysShiprocket: 4, daysDelhivery: 5 },
      9: { city: 'Srinagar / Army', state: 'Jammu & Kashmir', daysShiprocket: 5, daysDelhivery: 6 },
    };

    const region = regionMap[firstDigit] || {
      city: 'Metro City',
      state: 'India',
      daysShiprocket: 3,
      daysDelhivery: 4,
    };

    const isFreeShipping = cartTotal >= 499;
    const shippingFee = isFreeShipping ? 0 : 49;

    const today = new Date();
    const edd = new Date(today);
    edd.setDate(today.getDate() + region.daysShiprocket);

    const deliveryDateFormatted = edd.toLocaleDateString('en-IN', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });

    const options: CourierOption[] = [
      {
        courierName: 'Shiprocket',
        serviceType: 'Shiprocket Express (Air)',
        estimatedDays: region.daysShiprocket,
        deliveryDate: deliveryDateFormatted,
        shippingRate: shippingFee,
        isCodAvailable: true,
      },
      {
        courierName: 'Delhivery',
        serviceType: 'Delhivery Surface Premium',
        estimatedDays: region.daysDelhivery,
        deliveryDate: new Date(today.getTime() + region.daysDelhivery * 86400000).toLocaleDateString('en-IN', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        shippingRate: shippingFee,
        isCodAvailable: true,
      },
    ];

    return {
      pincode,
      isServiceable: true,
      city: region.city,
      state: region.state,
      estimatedDays: region.daysShiprocket,
      estimatedDeliveryDate: deliveryDateFormatted,
      shippingFee,
      isFreeShipping,
      options,
    };
  }

  /**
   * Prepares the shipment record for a parcel that staff already booked with the courier.
   * There is no courier API here, so the tracking number always comes from the caller.
   */
  async createShipment(order: {
    orderNumber: string;
    shippingAddress: { fullName?: string; phone?: string; pincode: string; addressLine1?: string; address?: string; city: string; state: string };
    totalAmount: number;
    awbNumber: string;
    paymentMethod?: string;
    items?: any[];
    courier?: 'Shiprocket' | 'Delhivery';
    weightGrams?: number;
    length?: number;
    breadth?: number;
    height?: number;
  }): Promise<{
    courier: 'Shiprocket' | 'Delhivery';
    awbNumber: string;
    trackingUrl: string;
    status: 'manifested';
    weightGrams: number;
    length: number;
    breadth: number;
    height: number;
    manifestData: any;
  }> {
    const courier: 'Shiprocket' | 'Delhivery' = order.courier || 'Shiprocket';
    const awbNumber = order.awbNumber;

    const weightGrams = order.weightGrams || 500;
    const length = order.length || 25;
    const breadth = order.breadth || 20;
    const height = order.height || 5;

    const isCod = order.paymentMethod === 'cod';
    const collectableAmount = isCod ? order.totalAmount : 0;

    const manifestData = {
      orderNumber: order.orderNumber,
      awbNumber,
      courier,
      shipper: {
        // Return address on shipping labels. Set SHIPPER_* in the environment for the real store details.
        name: this.configService.get<string>('SHIPPER_NAME') || 'Babu Textiles',
        address: this.configService.get<string>('SHIPPER_ADDRESS') || 'Rasipuram',
        city: this.configService.get<string>('SHIPPER_CITY') || 'Rasipuram',
        state: this.configService.get<string>('SHIPPER_STATE') || 'Tamil Nadu',
        pincode: this.configService.get<string>('SHIPPER_PINCODE') || '637408',
        phone: this.configService.get<string>('SHIPPER_PHONE') || '9600380075',
      },
      consignee: {
        name: order.shippingAddress.fullName || 'Customer',
        phone: order.shippingAddress.phone || '9999999999',
        address: order.shippingAddress.addressLine1 || order.shippingAddress.address || 'Customer Address',
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        pincode: order.shippingAddress.pincode,
      },
      package: {
        weightGrams,
        dimensionsCm: `${length}x${breadth}x${height}`,
        itemCount: order.items?.length || 1,
        itemsDescription: order.items?.map(it => `${it.title} (${it.size || 'M'}) x${it.quantity}`).join(', ') || 'Garments',
      },
      payment: {
        method: order.paymentMethod || 'razorpay',
        type: isCod ? 'CASH ON DELIVERY (COD)' : 'PREPAID',
        collectableAmount,
        totalInvoiceAmount: order.totalAmount,
      },
      generatedAt: new Date().toISOString(),
    };

    this.logger.log(`Created shipment for order ${order.orderNumber} via ${courier}, AWB: ${awbNumber}`);

    return {
      courier,
      awbNumber,
      trackingUrl:
        courier === 'Shiprocket'
          ? `https://shiprocket.co/tracking/${encodeURIComponent(awbNumber)}`
          : `https://www.delhivery.com/track/package/${encodeURIComponent(awbNumber)}`,
      status: 'manifested',
      weightGrams,
      length,
      breadth,
      height,
      manifestData,
    };
  }
}
