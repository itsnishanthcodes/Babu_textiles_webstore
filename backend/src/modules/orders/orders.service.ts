import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { generateOrderNumber } from '../../common/security/security.util';
import { CreateOrderDto } from './dto/create-order.dto';
import { VerifyPaymentDto } from './dto/verify-payment.dto';
import { TrackLookupDto } from './dto/track-lookup.dto';
import { RazorpayService } from '../../services/razorpay/razorpay.service';
import { LogisticsService } from '../../services/logistics/logistics.service';
import { SupabaseService } from '../../services/supabase/supabase.service';
import { CartCalculationResult, CartService } from '../cart/cart.service';
import { EmailService } from '../../services/email/email.service';
import { CatalogService } from '../catalog/catalog.service';
import { PromotionsService } from '../promotions/promotions.service';

export interface OrderRecord {
  orderNumber: string;
  items: any[];
  shippingAddress: any;
  subtotal: number;
  discount: number;
  shippingFee: number;
  totalAmount: number;
  paymentMethod: 'razorpay' | 'cod';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'cod_pending' | 'refunded' | 'partially_refunded';
  orderStatus: 'created' | 'confirmed' | 'dispatched' | 'delivered' | 'cancelled';
  refundedAmount?: number;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  courier?: 'Shiprocket' | 'Delhivery';
  awbNumber?: string;
  trackingUrl?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  createdAt: string;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  private readonly ordersStore = new Map<string, OrderRecord>();

  constructor(
    private readonly razorpayService: RazorpayService,
    private readonly logisticsService: LogisticsService,
    private readonly supabaseService: SupabaseService,
    private readonly cartService: CartService,
    private readonly emailService: EmailService,
    private readonly catalogService: CatalogService,
    private readonly promotionsService: PromotionsService,
  ) {
    this.seedInitialOrders();
  }

  private seedInitialOrders() {
    // Clean initial store: No dummy seed orders. Only real orders placed by customers or loaded from DB.
  }

  /** Maps an `orders` table row to an OrderRecord. */
  private mapOrderRow(r: any): OrderRecord {
    return {
      orderNumber: r.order_number,
      items: typeof r.items === 'string' ? JSON.parse(r.items) : r.items,
      shippingAddress:
        typeof r.shipping_address === 'string' ? JSON.parse(r.shipping_address) : r.shipping_address,
      subtotal: Number(r.subtotal),
      discount: Number(r.discount || 0),
      shippingFee: Number(r.shipping_fee || 0),
      totalAmount: Number(r.total_amount),
      paymentMethod: r.payment_method,
      paymentStatus: r.payment_status,
      orderStatus: r.order_status,
      refundedAmount: Number(r.refunded_amount || 0),
      razorpayOrderId: r.razorpay_order_id,
      razorpayPaymentId: r.razorpay_payment_id || r.payment_id,
      courier: r.courier,
      awbNumber: r.awb_number,
      trackingUrl: r.tracking_url,
      dispatchedAt: r.dispatched_at,
      deliveredAt: r.delivered_at,
      createdAt: r.created_at,
    };
  }

  /** Loads an order by exact order number: memory first, then PostgreSQL (survives restarts). */
  /** Reads the order from the database, because the cached copy may miss a payment or cancellation. */
  private async loadCurrentOrder(orderNumber: string): Promise<OrderRecord> {
    if (this.supabaseService.isPgConnected()) this.ordersStore.delete(orderNumber);
    const order = await this.loadOrder(orderNumber);
    if (!order) throw new NotFoundException(`Order ${orderNumber} not found.`);
    return order;
  }

  /** Online orders ship with nothing to collect, so they must be paid before they leave. */
  private assertMayShip(order: OrderRecord): void {
    if (order.orderStatus === 'cancelled') {
      throw new BadRequestException(`Order ${order.orderNumber} is cancelled and cannot be shipped.`);
    }
    if (order.paymentMethod === 'razorpay' && !['paid', 'partially_refunded'].includes(order.paymentStatus)) {
      throw new BadRequestException(
        `Order ${order.orderNumber} has not been paid (payment status: ${order.paymentStatus}) and cannot be shipped.`,
      );
    }
  }

  private async loadOrder(orderNumber: string): Promise<OrderRecord | undefined> {
    const cached = this.ordersStore.get(orderNumber);
    if (cached) return cached;
    if (!this.supabaseService.isPgConnected()) return undefined;
    try {
      const res = await this.supabaseService.query<any>(
        `SELECT * FROM orders WHERE order_number = $1 LIMIT 1`,
        [orderNumber],
      );
      if (!res.rows[0]) return undefined;
      const order = this.mapOrderRow(res.rows[0]);
      this.ordersStore.set(order.orderNumber, order);
      return order;
    } catch (err) {
      this.logger.warn(`Order lookup failed: ${err.message}`);
      return undefined;
    }
  }

  /* =========================================================================
     API MASKING UTILITIES (PII Protection for Public Endpoints)
  ========================================================================= */

  maskPhone(phone?: string): string {
    if (!phone) return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length >= 10) {
      const last10 = digits.slice(-10);
      return `${last10.slice(0, 2)}*****${last10.slice(-3)}`;
    }
    return phone.slice(0, 2) + '***' + phone.slice(-2);
  }

  maskEmail(email?: string): string {
    if (!email || !email.includes('@')) return '';
    const [local, domain] = email.split('@');
    if (local.length <= 2) return `${local[0]}***@${domain}`;
    return `${local[0]}***${local[local.length - 1]}@${domain}`;
  }

  maskName(name?: string): string {
    if (!name) return '';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) {
      return parts[0].length > 2 ? `${parts[0].slice(0, 2)}***` : parts[0];
    }
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }

  maskAddress(addr: any): any {
    if (!addr) return {};
    return {
      fullName: this.maskName(addr.fullName),
      phone: this.maskPhone(addr.phone),
      email: this.maskEmail(addr.email),
      street: addr.street ? `${String(addr.street).slice(0, 4)}*** (Masked)` : '***',
      city: addr.city || '',
      state: addr.state || '',
      pincode: addr.pincode || '',
    };
  }

  maskOrder(order: OrderRecord) {
    return {
      orderNumber: order.orderNumber,
      customerName: this.maskName(order.shippingAddress?.fullName),
      phone: this.maskPhone(order.shippingAddress?.phone),
      email: this.maskEmail(order.shippingAddress?.email),
      totalAmount: order.totalAmount,
      subtotal: order.subtotal,
      discount: order.discount,
      shippingFee: order.shippingFee,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      shippingAddress: this.maskAddress(order.shippingAddress),
      items: (order.items || []).map((i) => ({
        productId: i.productId,
        title: i.title,
        quantity: i.quantity,
        size: i.size,
        color: i.color,
        price: i.price,
        image: i.image,
      })),
      courier: order.courier,
      awbNumber: order.awbNumber,
      trackingUrl: order.trackingUrl,
      createdAt: order.createdAt,
      dispatchedAt: order.dispatchedAt,
      deliveredAt: order.deliveredAt,
    };
  }

  /* =========================================================================
     STOCK HELD BY ORDERS
     `reservation_expires_at` is the marker that an order still holds stock. Whoever clears it
     (payment, failure or expiry) is the only one allowed to commit or release that stock, so
     repeated or simultaneous events can never do it twice.
  ========================================================================= */

  private outOfStockMessage(line: { title: string; size?: string; quantity: number }): string {
    return `"${line.title}"${line.size ? ` (${line.size})` : ''} is out of stock or has fewer than ${line.quantity} left.`;
  }

  /** The variant a saved line refers to. Orders saved before variant ids were stored are looked up. */
  private async lineVariantId(line: any): Promise<string | null> {
    if (line.variantId) return line.variantId;
    const variant = await this.catalogService.findVariant(line.productId, line.size, line.color);
    return variant?.id || null;
  }

  /** Holds stock for all lines or for none of them. */
  private async reserveLines(items: any[]): Promise<{ failed?: any }> {
    const done: any[] = [];
    try {
      for (const line of items) {
        const variantId = await this.lineVariantId(line);
        if (!variantId) continue;
        if (!(await this.catalogService.reserveVariantStock(variantId, line.quantity))) {
          await this.releaseLines(done);
          return { failed: line };
        }
        done.push(line);
      }
      return {};
    } catch (err) {
      await this.releaseLines(done);
      throw err;
    }
  }

  private async releaseLines(items: any[]): Promise<number> {
    let released = 0;
    for (const line of items) {
      try {
        const variantId = await this.lineVariantId(line);
        if (!variantId) continue;
        await this.catalogService.releaseReservedStock(variantId, line.quantity);
        released++;
      } catch (err) {
        this.logger.error(`Could not release ${line.quantity} held unit(s) of ${line.sku || line.productId}: ${err.message}`);
      }
    }
    return released;
  }

  private async commitLines(order: OrderRecord): Promise<void> {
    for (const line of order.items) {
      try {
        const variantId = await this.lineVariantId(line);
        if (variantId) {
          await this.catalogService.commitReservedStock(variantId, line.quantity, order.orderNumber);
        } else {
          this.catalogService.reduceStock(line.productId, line.quantity, line.size);
        }
      } catch (err) {
        this.logger.error(`Could not deduct stock for order ${order.orderNumber}: ${err.message}`);
      }
    }
  }

  /**
   * Cancels an order once and gives back whatever stock it still has. Repeated or simultaneous
   * calls find it already cancelled and change nothing. Goods that left the shop are not added
   * back here: staff do that in Inventory when the parcel returns.
   */
  private async cancelOrder(order: OrderRecord): Promise<{ stockReturned: boolean }> {
    let before: { order_status: string; payment_status: string; payment_method: string; held: boolean } | undefined;
    if (this.supabaseService.isPgConnected()) {
      const res = await this.supabaseService.query<any>(
        `WITH current AS (
           SELECT id, order_status, payment_status, payment_method, reservation_expires_at IS NOT NULL AS held
           FROM orders WHERE order_number = $1 AND order_status <> 'cancelled'
           FOR UPDATE
         )
         UPDATE orders o SET order_status = 'cancelled', reservation_expires_at = NULL, updated_at = NOW()
         FROM current
         WHERE o.id = current.id
         RETURNING current.order_status, current.payment_status, current.payment_method, current.held`,
        [order.orderNumber],
      );
      before = res.rows[0];
    }
    order.orderStatus = 'cancelled';
    this.ordersStore.set(order.orderNumber, order);
    if (!before) return { stockReturned: false };

    if (before.held) return { stockReturned: (await this.releaseLines(order.items)) > 0 };
    // Only a confirmed order had its stock deducted. "created" means unpaid, or paid without stock.
    if (before.order_status !== 'confirmed') return { stockReturned: false };

    let returned = 0;
    for (const line of order.items) {
      try {
        const variantId = await this.lineVariantId(line);
        if (!variantId) continue;
        await this.catalogService.returnStock(variantId, line.quantity, order.orderNumber);
        returned++;
      } catch (err) {
        this.logger.error(`Could not return ${line.quantity} unit(s) of ${line.sku || line.productId}: ${err.message}`);
      }
    }
    return { stockReturned: returned > 0 };
  }

  /** Clears the order's hold marker. True only for the one caller that cleared it. */
  private async claimReservation(orderNumber: string): Promise<boolean> {
    const res = await this.supabaseService.query(
      `UPDATE orders SET reservation_expires_at = NULL
       WHERE order_number = $1 AND reservation_expires_at IS NOT NULL
       RETURNING id`,
      [orderNumber],
    );
    return res.rows.length > 0;
  }

  /** Removes a half-saved order. False if that failed, in which case the expiry job frees its stock. */
  private async discardOrder(orderNumber: string): Promise<boolean> {
    if (!this.supabaseService.isPgConnected()) return true;
    try {
      await this.supabaseService.query(`DELETE FROM orders WHERE order_number = $1`, [orderNumber]);
      return true;
    } catch (err) {
      this.logger.error(`Could not remove unfinished order ${orderNumber}: ${err.message}`);
      return false;
    }
  }

  private async persistNewOrder(
    order: OrderRecord,
    lines: CartCalculationResult['verifiedItems'],
    idempotencyKey: string | undefined,
    reservationExpiresAt: string | null,
  ): Promise<void> {
    if (!this.supabaseService.isPgConnected()) return;

    const orderInsertRes = await this.supabaseService.query<any>(
      `INSERT INTO orders (
        order_number, idempotency_key, customer_name, customer_email, customer_phone,
        shipping_address, items, subtotal, discount, shipping_fee, tax_amount,
        total_amount, payment_method, payment_status, order_status,
        reservation_expires_at, courier, awb_number, tracking_url, created_at, razorpay_order_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
      RETURNING id`,
      [
        order.orderNumber,
        idempotencyKey || null,
        order.shippingAddress.fullName,
        order.shippingAddress.email,
        order.shippingAddress.phone,
        JSON.stringify(order.shippingAddress),
        JSON.stringify(order.items),
        order.subtotal,
        order.discount,
        order.shippingFee,
        0,
        order.totalAmount,
        order.paymentMethod,
        order.paymentStatus,
        order.orderStatus,
        reservationExpiresAt,
        order.courier || null,
        order.awbNumber || null,
        order.trackingUrl || null,
        order.createdAt,
        order.razorpayOrderId || null,
      ],
    );

    const orderDbId = orderInsertRes.rows[0]?.id;

    // Persist immutable line-item snapshot in order_items
    for (const it of lines) {
      await this.supabaseService.query(
        `INSERT INTO order_items (
          order_id, order_number, product_id, variant_id, sku,
          title, size, color, unit_price, original_price,
          quantity, total_price, image_url, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())`,
        [
          orderDbId,
          order.orderNumber,
          it.productId,
          it.variantId || null,
          it.sku || null,
          it.title,
          it.size || null,
          it.color || null,
          it.price,
          it.originalPrice || it.price,
          it.quantity,
          it.itemTotal,
          it.image || null,
        ],
      );
    }
    this.logger.log(`Order ${order.orderNumber} & items persisted to Supabase PostgreSQL.`);
  }

  private sendConfirmationEmail(order: OrderRecord) {
    return this.emailService.sendOrderConfirmation({
      orderNumber: order.orderNumber,
      customerEmail: order.shippingAddress.email,
      customerName: order.shippingAddress.fullName,
      customerPhone: order.shippingAddress.phone,
      items: order.items,
      subtotal: order.subtotal,
      discount: order.discount,
      shippingFee: order.shippingFee,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      shippingAddress: order.shippingAddress,
    });
  }

  /**
   * Marks an order paid exactly once, whichever of the browser's verify call or the webhook
   * arrives first. A payment that arrives after the stock was given back only confirms the order
   * if the stock can be taken again; otherwise the order stays "created" and "paid" for staff
   * to arrange stock or a refund.
   */
  private async confirmPayment(
    order: OrderRecord,
    paymentId: string | undefined,
  ): Promise<'confirmed' | 'already' | 'needs_review'> {
    if (this.supabaseService.isPgConnected()) {
      const updated = await this.supabaseService.query(
        `UPDATE orders SET
           payment_status = 'paid',
           order_status = 'confirmed',
           payment_id = $2,
           payment_transaction_id = $2,
           payment_captured_at = NOW(),
           updated_at = NOW()
         WHERE order_number = $1 AND payment_status IN ('pending', 'failed')
         RETURNING id`,
        [order.orderNumber, paymentId || null],
      );
      if (updated.rows.length === 0) {
        this.ordersStore.delete(order.orderNumber); // the cached copy is out of date
        return 'already';
      }
    } else if (order.paymentStatus === 'paid') {
      return 'already';
    }

    order.paymentStatus = 'paid';
    order.orderStatus = 'confirmed';
    if (paymentId) order.razorpayPaymentId = paymentId;
    this.ordersStore.set(order.orderNumber, order);

    if (!(await this.secureStockForPaidOrder(order))) {
      order.orderStatus = 'created';
      this.logger.error(`Order ${order.orderNumber} is paid but has no stock set aside. It needs stock or a refund.`);
      await this.supabaseService
        .query(
          `UPDATE orders SET order_status = 'created', notes = $2, updated_at = NOW() WHERE order_number = $1`,
          [order.orderNumber, 'Paid, but no stock could be set aside. Arrange stock or refund.'],
        )
        .catch((err) => this.logger.error(`Could not flag order ${order.orderNumber}: ${err.message}`));
      return 'needs_review';
    }

    await this.commitLines(order);
    await this.sendConfirmationEmail(order);
    return 'confirmed';
  }

  /** True when the order still holds its stock, or the stock could be taken again. */
  private async secureStockForPaidOrder(order: OrderRecord): Promise<boolean> {
    if (!this.supabaseService.isPgConnected()) return true;
    try {
      if (await this.claimReservation(order.orderNumber)) return true;
      return !(await this.reserveLines(order.items)).failed;
    } catch (err) {
      this.logger.error(`Could not secure stock for paid order ${order.orderNumber}: ${err.message}`);
      return false;
    }
  }

  /**
   * Gives back stock held by checkouts that were not paid in time and cancels those orders.
   * Called every minute by the background jobs.
   */
  async releaseExpiredReservations(): Promise<
    Array<{ orderId: string; orderNumber: string; customerEmail: string; expiredAt: string; releasedVariantsCount: number }>
  > {
    if (!this.supabaseService.isPgConnected()) return [];

    // Failed and cancelled orders are left out: earlier versions gave their stock back without
    // clearing the marker, so releasing them here would free stock held by someone else.
    const expired = await this.supabaseService.query<any>(
      `SELECT id, order_number, items, reservation_expires_at, customer_email
       FROM orders
       WHERE (payment_status = 'pending' OR (payment_status = 'failed' AND order_status = 'created'))
         AND reservation_expires_at < NOW()
       ORDER BY reservation_expires_at
       LIMIT 50`,
    );

    const released: Awaited<ReturnType<OrdersService['releaseExpiredReservations']>> = [];
    for (const row of expired.rows) {
      try {
        // If a payment got there first, this matches nothing and the stock stays with the order.
        const claimed = await this.supabaseService.query(
          `UPDATE orders SET
             reservation_expires_at = NULL,
             order_status = CASE WHEN order_status = 'created' THEN 'cancelled' ELSE order_status END,
             updated_at = NOW()
           WHERE id = $1 AND reservation_expires_at IS NOT NULL AND payment_status IN ('pending', 'failed')
           RETURNING id`,
          [row.id],
        );
        if (claimed.rows.length === 0) continue;

        const items = typeof row.items === 'string' ? JSON.parse(row.items) : row.items || [];
        const releasedVariantsCount = await this.releaseLines(items);
        this.ordersStore.delete(row.order_number); // the cached copy is out of date
        released.push({
          orderId: row.id,
          orderNumber: row.order_number,
          customerEmail: row.customer_email,
          expiredAt: row.reservation_expires_at,
          releasedVariantsCount,
        });
        this.logger.log(`Released stock held by unpaid order ${row.order_number} (${releasedVariantsCount} line(s)).`);
      } catch (err) {
        this.logger.error(`Could not release stock for order ${row.order_number}: ${err.message}`);
      }
    }
    return released;
  }

  /**
   * Customer places order. Courier will NOT be chosen by customer; it is left for admin assignment.
   */
  async createOrder(dto: CreateOrderDto) {
    // 0. Idempotency Check: Prevent duplicate charges and multiple order creation
    if (dto.idempotencyKey && this.supabaseService.isPgConnected()) {
      try {
        const existingRes = await this.supabaseService.query<any>(
          `SELECT * FROM orders WHERE idempotency_key = $1 LIMIT 1`,
          [dto.idempotencyKey],
        );
        if (existingRes.rows.length > 0) {
          const r = existingRes.rows[0];
          this.logger.log(`Idempotent order replay matched existing order ${r.order_number}`);
          const mapped: OrderRecord = {
            orderNumber: r.order_number,
            items: typeof r.items === 'string' ? JSON.parse(r.items) : r.items,
            shippingAddress:
              typeof r.shipping_address === 'string'
                ? JSON.parse(r.shipping_address)
                : r.shipping_address,
            subtotal: Number(r.subtotal),
            discount: Number(r.discount || 0),
            shippingFee: Number(r.shipping_fee || 0),
            totalAmount: Number(r.total_amount),
            paymentMethod: r.payment_method,
            paymentStatus: r.payment_status,
            orderStatus: r.order_status,
            refundedAmount: Number(r.refunded_amount || 0),
            razorpayOrderId: r.razorpay_order_id,
            razorpayPaymentId: r.razorpay_payment_id,
            courier: r.courier,
            awbNumber: r.awb_number,
            trackingUrl: r.tracking_url,
            createdAt: r.created_at,
          };
          return {
            orderNumber: mapped.orderNumber,
            totalAmount: mapped.totalAmount,
            paymentMethod: mapped.paymentMethod,
            orderStatus: mapped.orderStatus,
            isIdempotentReplay: true,
            razorpay:
              r.payment_method === 'razorpay'
                ? {
                    orderId: mapped.razorpayOrderId,
                    amount: Math.round(mapped.totalAmount * 100),
                    currency: 'INR',
                    keyId: this.razorpayService.getKeyId(),
                  }
                : null,
            message: 'Order already created (idempotent replay).',
          };
        }
      } catch (err) {
        this.logger.warn(`Idempotency check error: ${err.message}`);
      }
    }

    // 1. Phone & Pincode Sanitization
    const cleanPhone = dto.shippingAddress.phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      throw new BadRequestException('Please provide a valid 10-digit phone number.');
    }
    const cleanPincode = dto.shippingAddress.pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPincode)) {
      throw new BadRequestException('Please provide a valid 6-digit Indian postal pincode.');
    }

    // 2. Resolve every line against the catalogue. Unknown products, sizes and unpublished items
    // are refused here, and titles, prices and photos from the browser are ignored.
    const calc = await this.cartService.calculateCart({
      items: dto.items,
      couponCode: dto.couponCode,
      pincode: cleanPincode,
      paymentMethod: dto.paymentMethod,
      customerEmail: dto.shippingAddress.email,
      customerPhone: cleanPhone,
    });

    const lines = calc.verifiedItems;
    for (const line of lines) {
      // Quick check against the catalogue copy; the reservation below is the one that counts.
      if (!this.catalogService.checkStockAvailable(line.productId, line.quantity, line.size)) {
        throw new BadRequestException(this.outOfStockMessage(line));
      }
    }

    const orderNumber = generateOrderNumber();

    const order: OrderRecord = {
      orderNumber,
      items: lines.map((line) => ({
        productId: line.productId,
        variantId: line.variantId,
        sku: line.sku,
        title: line.title,
        handle: line.handle,
        price: line.price,
        originalPrice: line.originalPrice,
        quantity: line.quantity,
        size: line.size,
        color: line.color,
        image: line.image,
      })),
      shippingAddress: {
        ...dto.shippingAddress,
        phone: cleanPhone,
        pincode: cleanPincode,
      },
      subtotal: calc.subtotal,
      discount: calc.discount,
      shippingFee: calc.shippingFee,
      totalAmount: calc.finalTotal,
      paymentMethod: dto.paymentMethod,
      paymentStatus: dto.paymentMethod === 'cod' ? 'cod_pending' : 'pending',
      orderStatus: dto.paymentMethod === 'cod' ? 'confirmed' : 'created',
      createdAt: new Date().toISOString(),
    };

    let razorpayDetails: { orderId: string; amount: number; currency: string; keyId: string } | null = null;
    const reservationExpiresAt =
      dto.paymentMethod === 'razorpay'
        ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
        : null;

    // Hold the stock first, so a failure at any later step can give back exactly what was taken.
    const held = await this.reserveLines(order.items);
    if (held.failed) throw new BadRequestException(this.outOfStockMessage(held.failed));

    try {
      if (dto.paymentMethod === 'razorpay') {
        razorpayDetails = await this.razorpayService.createOrder(order.totalAmount, orderNumber, {
          orderNumber,
          customerEmail: order.shippingAddress.email,
          customerPhone: order.shippingAddress.phone,
        });
        order.razorpayOrderId = razorpayDetails.orderId;
      }
      await this.persistNewOrder(order, lines, dto.idempotencyKey, reservationExpiresAt);
    } catch (err) {
      // Don't tell the customer the order exists if it was never saved.
      this.logger.error(`Could not place order ${orderNumber}: ${err?.message || err?.error?.description || err}`);
      if (await this.discardOrder(orderNumber)) await this.releaseLines(order.items);
      throw new ServiceUnavailableException('We could not place your order right now. Please try again.');
    }

    this.ordersStore.set(orderNumber, order);

    // Cash on delivery is confirmed immediately, so the held stock is deducted now.
    if (dto.paymentMethod === 'cod') await this.commitLines(order);

    // Record promotion redemptions if applied
    for (const promo of calc.appliedPromotions || []) {
      await this.promotionsService.recordRedemption(
        promo.id,
        order.orderNumber,
        order.shippingAddress.email,
        order.shippingAddress.phone,
        promo.discountAmount,
      );
    }

    // COD Order: send the confirmation email only after the order is saved.
    if (order.paymentMethod === 'cod') {
      await this.sendConfirmationEmail(order);
    }

    return {
      orderNumber: order.orderNumber,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      razorpay: razorpayDetails,
      message:
        dto.paymentMethod === 'cod'
          ? 'Order confirmed. A confirmation email has been sent to your email.'
          : 'Payment initiated. Please complete transaction via Razorpay.',
    };
  }

  /**
   * Verify Razorpay Payment and send confirmation email
   */
  async verifyPayment(dto: VerifyPaymentDto) {
    const order = await this.loadOrder(dto.orderNumber);
    if (!order || order.paymentMethod !== 'razorpay') {
      throw new NotFoundException(`Order ${dto.orderNumber} not found.`);
    }

    // The signature must be for THIS order's Razorpay order id, otherwise a payment made
    // for a cheaper order could be replayed to confirm this one.
    if (!order.razorpayOrderId || order.razorpayOrderId !== dto.razorpayOrderId) {
      throw new BadRequestException('Payment does not belong to this order.');
    }

    const isValid = this.razorpayService.verifySignature(
      dto.razorpayOrderId,
      dto.razorpayPaymentId,
      dto.razorpaySignature,
    );

    if (!isValid) {
      // Do not change the order or release stock here: anyone can call this endpoint.
      // Unpaid reservations expire through the cleanup job and the payment.failed webhook.
      throw new BadRequestException('Payment signature verification failed.');
    }

    if (order.paymentStatus === 'paid') {
      // Idempotent: a repeat call must not commit stock or send email again.
      return {
        success: true,
        message: 'Payment already verified.',
        orderNumber: order.orderNumber,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        order: this.maskOrder(order),
      };
    }

    let outcome: 'confirmed' | 'already' | 'needs_review';
    try {
      outcome = await this.confirmPayment(order, dto.razorpayPaymentId);
    } catch (err) {
      this.logger.error(`Could not record the payment for ${order.orderNumber}: ${err.message}`);
      throw new ServiceUnavailableException(
        'We received your payment but could not confirm the order yet. Please do not pay again. We will confirm it shortly.',
      );
    }
    if (outcome !== 'confirmed') {
      const current = (await this.loadOrder(order.orderNumber)) || order;
      return {
        success: true,
        message:
          outcome === 'already'
            ? 'Payment already verified.'
            : 'Payment received. We are checking stock for your order and will contact you.',
        orderNumber: current.orderNumber,
        paymentStatus: current.paymentStatus,
        orderStatus: current.orderStatus,
        order: this.maskOrder(current),
      };
    }

    return {
      success: true,
      message: 'Payment verified and order confirmed! Confirmation email sent.',
      orderNumber: order.orderNumber,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      order: this.maskOrder(order),
    };
  }

  /**
   * Authoritative Razorpay Webhook Handler & Payment State Machine
   * Supports: payment.captured, order.paid, payment.failed, refund.processed
   */
  async handleWebhook(payload: any, signature: string, rawBody?: any) {
    this.logger.log(`Received Razorpay webhook event: ${payload?.event}`);

    // 1. Raw Body HMAC SHA-256 Signature Verification
    const isValid = this.razorpayService.verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      this.logger.warn('Razorpay webhook signature verification failed.');
      throw new BadRequestException('Invalid webhook signature.');
    }

    const event = payload?.event;
    const refundId = payload?.payload?.refund?.entity?.id;
    const eventId = payload?.id || payload?.event_id || (payload?.payload?.payment?.entity?.id ? `evt_${payload.payload.payment.entity.id}_${event}` : null);

    // 2. Webhook Event Idempotency: Reject duplicate processing
    if (eventId && !refundId && this.supabaseService.isPgConnected()) {
      try {
        const dupCheck = await this.supabaseService.query<any>(
          'SELECT id FROM payment_transactions WHERE event_id = $1 LIMIT 1',
          [eventId],
        );
        if (dupCheck.rows.length > 0) {
          this.logger.log(`Webhook event ${eventId} already processed (idempotent skip).`);
          return { success: true, message: 'Event already processed', duplicate: true };
        }
      } catch (err) {
        this.logger.warn(`Webhook idempotency check error: ${err.message}`);
      }
    }

    const paymentEntity = payload?.payload?.payment?.entity;
    const orderEntity = payload?.payload?.order?.entity;
    const refundEntity = payload?.payload?.refund?.entity;

    const orderNumber =
      paymentEntity?.notes?.orderNumber ||
      orderEntity?.receipt ||
      orderEntity?.notes?.orderNumber ||
      refundEntity?.notes?.orderNumber;

    const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
    const razorpayPaymentId = paymentEntity?.id || refundEntity?.payment_id;
    const amountInRupees = paymentEntity?.amount ? paymentEntity.amount / 100 : (orderEntity?.amount ? orderEntity.amount / 100 : 0);

    // 3. Resolve Order (from memory or Supabase PostgreSQL)
    let order: OrderRecord | undefined;
    let orderDbId: string | null = null;

    if (orderNumber) {
      order = this.ordersStore.get(orderNumber);
    }
    if (!order && razorpayOrderId) {
      order = Array.from(this.ordersStore.values()).find(
        (o) => o.razorpayOrderId === razorpayOrderId,
      );
    }

    if (!order && this.supabaseService.isPgConnected()) {
      try {
        const dbRes = await this.supabaseService.query<any>(
          `SELECT * FROM orders 
           WHERE order_number = $1 OR razorpay_order_id = $2
           LIMIT 1`,
          [orderNumber || '', razorpayOrderId || ''],
        );
        if (dbRes.rows[0]) {
          const r = dbRes.rows[0];
          orderDbId = r.id;
          order = {
            orderNumber: r.order_number,
            items: typeof r.items === 'string' ? JSON.parse(r.items) : r.items,
            shippingAddress: typeof r.shipping_address === 'string' ? JSON.parse(r.shipping_address) : r.shipping_address,
            subtotal: Number(r.subtotal),
            discount: Number(r.discount || 0),
            shippingFee: Number(r.shipping_fee || 0),
            totalAmount: Number(r.total_amount),
            paymentMethod: r.payment_method,
            paymentStatus: r.payment_status,
            orderStatus: r.order_status,
            refundedAmount: Number(r.refunded_amount || 0),
            razorpayOrderId: r.razorpay_order_id,
            razorpayPaymentId: r.razorpay_payment_id,
            courier: r.courier,
            awbNumber: r.awb_number,
            trackingUrl: r.tracking_url,
            createdAt: r.created_at,
          };
          this.ordersStore.set(order.orderNumber, order);
        }
      } catch (err) {
        this.logger.warn(`Database order lookup failed: ${err.message}`);
      }
    }

    if (!order) {
      this.logger.warn(`Webhook received for order ${orderNumber || razorpayOrderId}, but order not found.`);
      return { success: true, message: 'Order not found.' };
    }

    // 4. Payment State Machine Transitions

    // State Transition: PAYMENT.CAPTURED / ORDER.PAID
    if (event === 'payment.captured' || event === 'order.paid') {
      if (order.paymentStatus === 'paid') {
        this.logger.log(`Order ${order.orderNumber} is already marked as paid.`);
        return { success: true, message: 'Already marked as paid.' };
      }

      if (
        (order.razorpayOrderId && razorpayOrderId && order.razorpayOrderId !== razorpayOrderId) ||
        (paymentEntity?.amount && Number(paymentEntity.amount) + 1 < Math.round(order.totalAmount * 100))
      ) {
        this.logger.error(
          `Webhook payment for ${order.orderNumber} does not match the order (Razorpay order or amount). Not marking paid.`,
        );
        return { success: true, message: 'Payment does not match order; flagged for review.' };
      }

      // A database error here is returned to Razorpay, which then sends the event again.
      const outcome = await this.confirmPayment(order, razorpayPaymentId);
      if (outcome === 'already') {
        return { success: true, message: 'Already marked as paid.' };
      }

      if (this.supabaseService.isPgConnected()) {
        try {
          // Record payment transaction audit entry
          await this.supabaseService.query(
            `INSERT INTO payment_transactions (
               order_id, order_number, gateway, event_id, event_type,
               gateway_order_id, gateway_payment_id, gateway_signature,
               amount, currency, status, raw_payload
             ) VALUES ($1, $2, 'razorpay', $3, $4, $5, $6, $7, $8, 'INR', 'captured', $9)`,
            [
              orderDbId,
              order.orderNumber,
              eventId,
              event,
              razorpayOrderId || null,
              razorpayPaymentId || null,
              signature || null,
              amountInRupees,
              JSON.stringify(payload),
            ],
          );
        } catch (err) {
          this.logger.warn(`Could not record payment transaction: ${err.message}`);
        }
      }

      this.logger.log(`Webhook: payment for order ${order.orderNumber} recorded (${outcome}).`);
      return { success: true, orderNumber: order.orderNumber, status: outcome };
    }

    // State Transition: PAYMENT.FAILED
    if (event === 'payment.failed') {
      const errorCode = paymentEntity?.error_code || 'PAYMENT_FAILED';
      const errorDesc = paymentEntity?.error_description || 'Payment failed during checkout';

      // Only an order still waiting for payment can fail. A late message about an earlier
      // attempt must not cancel an order that has been paid since.
      if (this.supabaseService.isPgConnected()) {
        // The hold marker is cleared in the same statement, so the stock is given back once.
        const failed = await this.supabaseService.query<any>(
          `WITH before AS (
             SELECT id, reservation_expires_at IS NOT NULL AS held FROM orders
             WHERE order_number = $2 AND payment_status = 'pending'
             FOR UPDATE
           )
           UPDATE orders o SET
             payment_status = 'failed',
             order_status = 'cancelled',
             reservation_expires_at = NULL,
             notes = $1,
             updated_at = NOW()
           FROM before
           WHERE o.id = before.id
           RETURNING before.held`,
          [`Payment failed: ${errorDesc}`, order.orderNumber],
        );
        if (failed.rows.length === 0) {
          this.ordersStore.delete(order.orderNumber); // the cached copy may be out of date
          return { success: true, message: 'Order is no longer waiting for payment; event ignored.' };
        }
        if (failed.rows[0].held) await this.releaseLines(order.items);
      } else if (order.paymentStatus !== 'pending') {
        return { success: true, message: 'Order is no longer waiting for payment; event ignored.' };
      }

      order.paymentStatus = 'failed';
      order.orderStatus = 'cancelled';
      this.ordersStore.set(order.orderNumber, order);

      if (this.supabaseService.isPgConnected()) {
        try {
          await this.supabaseService.query(
            `INSERT INTO payment_transactions (
               order_id, order_number, gateway, event_id, event_type,
               gateway_order_id, gateway_payment_id, gateway_signature,
               amount, currency, status, error_code, error_description, raw_payload
             ) VALUES ($1, $2, 'razorpay', $3, $4, $5, $6, $7, $8, 'INR', 'failed', $9, $10, $11)`,
            [
              orderDbId,
              order.orderNumber,
              eventId,
              event,
              razorpayOrderId || null,
              razorpayPaymentId || null,
              signature || null,
              amountInRupees,
              errorCode,
              errorDesc,
              JSON.stringify(payload),
            ],
          );
        } catch (err) {
          this.logger.warn(`Could not record failed payment: ${err.message}`);
        }
      }

      this.logger.log(`⚠️ Webhook: Order ${order.orderNumber} payment failed; reserved inventory released.`);
      return { success: true, orderNumber: order.orderNumber, status: 'failed' };
    }

    // State Transition: REFUND.PROCESSED
    // Razorpay also sends refund.created for the same refund, before the money moves. It is ignored.
    if (event === 'refund.processed' && refundId) {
      return this.recordRefund(order, refundEntity, razorpayPaymentId, razorpayOrderId, payload);
    }

    return { success: true, message: `Ignored event: ${event}` };
  }

  /**
   * Adds a refund to the order once per refund id, however often Razorpay reports it. Saving the
   * refund and adding it up is one statement, so a database error leaves nothing half done and
   * Razorpay's next attempt completes it.
   */
  private async recordRefund(
    order: OrderRecord,
    refund: any,
    paymentId: string | undefined,
    razorpayOrderId: string | undefined,
    payload: any,
  ) {
    const amount = Number(refund.amount || 0) / 100;
    if (this.supabaseService.isPgConnected()) {
      await this.supabaseService.query(
        `WITH saved AS (
           INSERT INTO payment_transactions (
             order_id, order_number, gateway, event_id, event_type,
             gateway_order_id, gateway_payment_id, amount, currency, status, raw_payload
           ) VALUES (
             (SELECT id FROM orders WHERE order_number = $1), $1, 'razorpay', $2, 'refund.processed',
             $3, $4, $5::numeric, 'INR', 'refunded', $6
           )
           ON CONFLICT (event_id) DO NOTHING
           RETURNING order_number, amount
         )
         UPDATE orders o SET
           refunded_amount = COALESCE(o.refunded_amount, 0) + saved.amount,
           payment_status = CASE
             WHEN COALESCE(o.refunded_amount, 0) + saved.amount >= o.total_amount THEN 'refunded'
             ELSE 'partially_refunded'
           END,
           updated_at = NOW()
         FROM saved
         WHERE o.order_number = saved.order_number`,
        [order.orderNumber, `refund_${refund.id}`, razorpayOrderId || null, paymentId || null, amount, JSON.stringify(payload)],
      );
      order = await this.loadCurrentOrder(order.orderNumber);
    } else {
      order.refundedAmount = (order.refundedAmount || 0) + amount;
      order.paymentStatus = order.refundedAmount >= order.totalAmount ? 'refunded' : 'partially_refunded';
    }

    if (order.paymentStatus === 'refunded') await this.cancelOrder(order);
    this.logger.log(`Webhook: refund ${refund.id} of ₹${amount} recorded for order ${order.orderNumber}.`);
    return { success: true, orderNumber: order.orderNumber, status: order.paymentStatus };
  }

  /**
   * Track order by Order Number and Mobile Number
   */
  async trackLookup(dto: TrackLookupDto) {
    const cleanOrderNumber = dto.orderNumber.trim().toUpperCase();
    const cleanPhone = dto.phone.replace(/\D/g, '').slice(-10); // last 10 digits
    const notFound = 'No order found for that order number and mobile number.';

    if (cleanPhone.length !== 10) {
      throw new BadRequestException('Please enter the 10-digit mobile number used at checkout.');
    }

    // Exact match only: no fuzzy or wildcard matching on order numbers.
    const order = await this.loadOrder(cleanOrderNumber);

    const orderPhone = (order?.shippingAddress?.phone || '').replace(/\D/g, '').slice(-10);
    if (!order || !orderPhone || orderPhone !== cleanPhone) {
      // Same message for "no such order" and "wrong phone" so order numbers can't be probed.
      throw new NotFoundException(notFound);
    }

    const statusStepMap: Record<string, number> = {
      created: 1,
      confirmed: 2,
      dispatched: 3,
      delivered: 4,
      cancelled: 0,
    };

    let statusMessage =
      'Order confirmed. Quality inspection and packaging are underway at our fulfillment center.';
    if (order.orderStatus === 'dispatched') {
      statusMessage =
        'Your package has been dispatched from our fulfillment center and is on its way to your destination.';
    } else if (order.orderStatus === 'delivered') {
      statusMessage = 'Your package has been delivered successfully. Thank you for choosing Babu Textiles!';
    } else if (order.orderStatus === 'cancelled') {
      statusMessage = 'This order was cancelled.';
    }

    const masked = this.maskOrder(order);

    return {
      ...masked,
      statusStep: statusStepMap[order.orderStatus] || 2,
      statusMessage,
    };
  }

  /**
   * ADMIN ACTION: Comprehensive Order Fulfillment & Shipment Creation
   */
  async fulfillOrder(
    orderNumber: string,
    options: {
      awbNumber: string;
      courier?: 'Shiprocket' | 'Delhivery';
      weightGrams?: number;
      length?: number;
      breadth?: number;
      height?: number;
      pickupDate?: string;
      pickupSlot?: string;
    },
  ) {
    const order = await this.loadCurrentOrder(orderNumber);
    this.assertMayShip(order);
    if (!options.awbNumber) throw new BadRequestException('Enter the tracking number (AWB) from your courier.');
    await this.assertTrackingNumberFree(options.awbNumber, order.orderNumber);
    let orderDbId: string | null = null;

    const courier: 'Shiprocket' | 'Delhivery' = options.courier || 'Shiprocket';
    const shipmentData = await this.logisticsService.createShipment({
      orderNumber: order.orderNumber,
      shippingAddress: order.shippingAddress,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      items: order.items,
      courier,
      awbNumber: options.awbNumber,
      weightGrams: options.weightGrams,
      length: options.length,
      breadth: options.breadth,
      height: options.height,
    });

    const pickupDate = options.pickupDate || null;
    const pickupSlot = options.pickupSlot || null;
    const pickupStatus: string = pickupDate && pickupSlot ? 'pickup_scheduled' : shipmentData.status;

    order.courier = shipmentData.courier;
    order.awbNumber = shipmentData.awbNumber;
    order.trackingUrl = shipmentData.trackingUrl;
    order.orderStatus = 'dispatched';
    order.dispatchedAt = new Date().toISOString();
    this.ordersStore.set(order.orderNumber, order);

    // Persist shipment and updated order in Supabase PostgreSQL
    let createdShipmentId = null;
    if (this.supabaseService.isPgConnected()) {
      try {
        if (!orderDbId) {
          const ordRes = await this.supabaseService.query<any>(
            `SELECT id FROM orders WHERE order_number = $1 LIMIT 1`,
            [order.orderNumber],
          );
          if (ordRes.rows[0]) orderDbId = ordRes.rows[0].id;
        }

        const shipInsert = await this.supabaseService.query<any>(
          `INSERT INTO shipments (
             order_id, order_number, courier, awb_number, tracking_url,
             status, pickup_scheduled_at, pickup_slot,
             weight_grams, length_cm, breadth_cm, height_cm,
             manifest_data, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8,
             $9, $10, $11, $12,
             $13, NOW(), NOW()
           )
           ON CONFLICT (awb_number) DO UPDATE SET
             courier = EXCLUDED.courier,
             tracking_url = EXCLUDED.tracking_url,
             status = EXCLUDED.status,
             pickup_scheduled_at = EXCLUDED.pickup_scheduled_at,
             pickup_slot = EXCLUDED.pickup_slot,
             manifest_data = EXCLUDED.manifest_data,
             updated_at = NOW()
           WHERE shipments.order_number = EXCLUDED.order_number
           RETURNING *`,
          [
            orderDbId,
            order.orderNumber,
            shipmentData.courier,
            shipmentData.awbNumber,
            shipmentData.trackingUrl,
            pickupStatus,
            pickupDate ? new Date(pickupDate).toISOString() : null,
            pickupSlot,
            shipmentData.weightGrams,
            shipmentData.length,
            shipmentData.breadth,
            shipmentData.height,
            JSON.stringify(shipmentData.manifestData),
          ],
        );
        if (!shipInsert.rows[0]) throw new Error('the tracking number was taken by another order');
        createdShipmentId = shipInsert.rows[0].id;

        // Correcting a mistyped number replaces the earlier shipment of this order.
        await this.supabaseService.query(
          `UPDATE shipments SET status = 'cancelled', updated_at = NOW()
           WHERE order_number = $1 AND awb_number <> $2 AND status <> 'cancelled'`,
          [order.orderNumber, order.awbNumber],
        );

        await this.supabaseService.query(
          `UPDATE orders SET
             courier = $1,
             awb_number = $2,
             tracking_url = $3,
             order_status = 'dispatched',
             dispatched_at = NOW(),
             updated_at = NOW()
           WHERE order_number = $4`,
          [order.courier, order.awbNumber, order.trackingUrl, order.orderNumber],
        );
      } catch (err) {
        // Without a saved shipment the customer must not be told that the parcel is on its way.
        this.ordersStore.delete(order.orderNumber);
        this.logger.error(`Could not save the shipment of ${order.orderNumber}: ${err.message}`);
        throw new ServiceUnavailableException('The shipment could not be saved. No email was sent. Please try again.');
      }
    }

    // Send dispatch notification email
    await this.emailService.sendDispatchNotification({
      orderNumber: order.orderNumber,
      customerEmail: order.shippingAddress.email,
      customerName: order.shippingAddress.fullName,
      customerPhone: order.shippingAddress.phone,
      courier: order.courier,
      awbNumber: order.awbNumber,
      trackingUrl: order.trackingUrl,
    }).catch(() => {});

    return {
      success: true,
      message: `Shipment created via ${shipmentData.courier} with AWB ${shipmentData.awbNumber}`,
      shipment: {
        id: createdShipmentId,
        orderNumber: order.orderNumber,
        courier: shipmentData.courier,
        awbNumber: shipmentData.awbNumber,
        trackingUrl: shipmentData.trackingUrl,
        status: pickupStatus,
        pickupScheduledAt: pickupDate,
        pickupSlot,
        weightGrams: shipmentData.weightGrams,
        dimensions: `${shipmentData.length}x${shipmentData.breadth}x${shipmentData.height} cm`,
        manifestData: shipmentData.manifestData,
      },
      order,
    };
  }

  /**
   * ADMIN ACTION: Assign Courier (Shiprocket or Delhivery)
   */
  async assignCourier(orderNumber: string, courier: 'Shiprocket' | 'Delhivery', awbNumber: string) {
    return this.fulfillOrder(orderNumber, { courier, awbNumber });
  }

  /** One tracking number belongs to one parcel, so a number pasted twice is refused. */
  private async assertTrackingNumberFree(awbNumber: string, orderNumber: string): Promise<void> {
    if (!this.supabaseService.isPgConnected()) return;
    const used = await this.supabaseService.query<any>(
      `SELECT order_number FROM shipments WHERE awb_number = $1 AND order_number <> $2 LIMIT 1`,
      [awbNumber, orderNumber],
    );
    if (used.rows[0]) {
      throw new BadRequestException(`Tracking number ${awbNumber} is already used for order ${used.rows[0].order_number}.`);
    }
  }

  async getAllShipments() {
    if (this.supabaseService.isPgConnected()) {
      try {
        const res = await this.supabaseService.query<any>(
          `SELECT s.*, o.shipping_address, o.payment_method, o.total_amount, o.order_status as order_status_curr
           FROM shipments s
           LEFT JOIN orders o ON s.order_id = o.id OR s.order_number = o.order_number
           ORDER BY s.created_at DESC`,
        );
        return res.rows;
      } catch (err) {
        this.logger.warn(`Error querying shipments: ${err.message}`);
      }
    }
    return [];
  }

  async getShipment(identifier: string) {
    if (this.supabaseService.isPgConnected()) {
      try {
        const res = await this.supabaseService.query<any>(
          `SELECT s.*, o.shipping_address, o.items, o.payment_method, o.total_amount
           FROM shipments s
           LEFT JOIN orders o ON s.order_id = o.id OR s.order_number = o.order_number
           WHERE s.awb_number = $1 OR s.order_number = $1
           LIMIT 1`,
          [identifier],
        );
        if (res.rows[0]) return res.rows[0];
      } catch (err) {
        this.logger.warn(`Error getting shipment ${identifier}: ${err.message}`);
      }
    }
    throw new NotFoundException(`Shipment ${identifier} not found.`);
  }

  /** Notes when the courier will collect. The pickup itself is booked in the courier's own dashboard. */
  async schedulePickup(awbNumber: string, pickupDate: string, pickupSlot: string) {
    if (this.supabaseService.isPgConnected()) {
      const res = await this.supabaseService.query(
        `UPDATE shipments SET
           status = CASE WHEN status = 'manifested' THEN 'pickup_scheduled' ELSE status END,
           pickup_scheduled_at = $1,
           pickup_slot = $2,
           updated_at = NOW()
         WHERE awb_number = $3
         RETURNING id`,
        [new Date(pickupDate).toISOString(), pickupSlot, awbNumber],
      );
      if (res.rows.length === 0) throw new NotFoundException(`Shipment ${awbNumber} not found.`);
    }
    return { success: true, awbNumber, pickupDate, pickupSlot, status: 'pickup_scheduled' as const };
  }

  async updateShipmentStatus(awbNumber: string, status: string) {
    if (this.supabaseService.isPgConnected()) {
      try {
        const res = await this.supabaseService.query<any>(
          `UPDATE shipments SET
             status = $1,
             updated_at = NOW()
           WHERE awb_number = $2
           RETURNING *`,
          [status, awbNumber],
        );
        const shipment = res.rows[0];
        if (shipment && status === 'delivered') {
          await this.supabaseService.query(
            `UPDATE orders SET
               order_status = 'delivered',
               delivered_at = NOW(),
               updated_at = NOW()
             WHERE order_number = $1`,
            [shipment.order_number],
          );
          const memOrder = this.ordersStore.get(shipment.order_number);
          if (memOrder) {
            memOrder.orderStatus = 'delivered';
            memOrder.deliveredAt = new Date().toISOString();
          }
        }
        return { success: true, shipment };
      } catch (err) {
        this.logger.warn(`Error updating shipment status: ${err.message}`);
      }
    }
    return { success: true, awbNumber, status };
  }

  async getShippingLabel(awbNumber: string) {
    const shipment = await this.getShipment(awbNumber);
    const manifest = shipment.manifest_data || {};
    return {
      success: true,
      shipmentId: shipment.id,
      awbNumber: shipment.awb_number,
      orderNumber: shipment.order_number,
      courier: shipment.courier,
      status: shipment.status,
      weightGrams: shipment.weight_grams,
      dimensions: `${shipment.length_cm}x${shipment.breadth_cm}x${shipment.height_cm} cm`,
      pickupScheduledAt: shipment.pickup_scheduled_at,
      label: manifest,
    };
  }

  /**
   * ADMIN ACTION: Update general status
   */
  async updateOrderStatus(orderNumber: string, status: OrderRecord['orderStatus']) {
    const order = await this.loadCurrentOrder(orderNumber);
    if (status === 'cancelled') {
      const { stockReturned } = await this.cancelOrder(order);
      const paidOnline = order.paymentMethod === 'razorpay' && ['paid', 'partially_refunded'].includes(order.paymentStatus);
      return { success: true, order, stockReturned, refundNeeded: paidOnline };
    }
    if (order.orderStatus === 'cancelled') {
      // Its stock may already be sold to someone else.
      throw new BadRequestException(`Order ${orderNumber} is cancelled and cannot be reopened. Please place a new order.`);
    }
    if (status === 'dispatched' || status === 'delivered') this.assertMayShip(order);

    order.orderStatus = status;
    if (status === 'dispatched') {
      order.dispatchedAt = new Date().toISOString();
      await this.emailService
        .sendDispatchNotification({
          orderNumber: order.orderNumber,
          customerEmail: order.shippingAddress.email,
          customerName: order.shippingAddress.fullName,
        })
        .catch(() => {});
    } else if (status === 'delivered') {
      order.deliveredAt = new Date().toISOString();
    }

    this.ordersStore.set(orderNumber, order);

    // Update status in Supabase PostgreSQL if connected
    if (this.supabaseService.isPgConnected()) {
      try {
        await this.supabaseService.query(
          `UPDATE orders SET
            order_status = $1,
            dispatched_at = $2,
            delivered_at = $3
          WHERE order_number = $4`,
          [order.orderStatus, order.dispatchedAt || null, order.deliveredAt || null, order.orderNumber],
        );
      } catch (err) {
        this.logger.warn(`Could not update order status in Supabase PostgreSQL: ${err.message}`);
      }
    }

    return { success: true, order };
  }

  /**
   * ADMIN ACTION: Get all orders
   */
  async getAllOrders(statusFilter?: string) {
    if (this.supabaseService.isPgConnected()) {
      try {
        const res = await this.supabaseService.query<any>(
          `SELECT * FROM orders ORDER BY created_at DESC`,
        );
        for (const r of res.rows) {
          const order: OrderRecord = {
            orderNumber: r.order_number,
            items: typeof r.items === 'string' ? JSON.parse(r.items) : r.items,
            shippingAddress:
              typeof r.shipping_address === 'string'
                ? JSON.parse(r.shipping_address)
                : r.shipping_address,
            subtotal: Number(r.subtotal),
            discount: Number(r.discount || 0),
            shippingFee: Number(r.shipping_fee || 0),
            totalAmount: Number(r.total_amount),
            paymentMethod: r.payment_method,
            paymentStatus: r.payment_status,
            orderStatus: r.order_status,
            refundedAmount: Number(r.refunded_amount || 0),
            razorpayOrderId: r.razorpay_order_id,
            razorpayPaymentId: r.razorpay_payment_id,
            courier: r.courier,
            awbNumber: r.awb_number,
            trackingUrl: r.tracking_url,
            dispatchedAt: r.dispatched_at,
            deliveredAt: r.delivered_at,
            createdAt: r.created_at,
          };
          this.ordersStore.set(order.orderNumber, order);
        }
      } catch (err) {
        this.logger.warn(`Could not load orders from Supabase PG: ${err.message}`);
      }
    }

    let list = Array.from(this.ordersStore.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    if (statusFilter && statusFilter !== 'all') {
      list = list.filter((o) => o.orderStatus === statusFilter);
    }

    return list;
  }

  async getOrder(orderNumber: string) {
    const order = await this.loadOrder(String(orderNumber || '').trim().toUpperCase());
    if (!order) {
      throw new NotFoundException(`Order ${orderNumber} not found.`);
    }
    return this.maskOrder(order);
  }
}
