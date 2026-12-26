import { OrdersService } from './orders.service';

/**
 * Stock and payment rules of OrdersService, with every collaborator replaced by a small fake.
 * The fake database keeps one orders table and understands only the statements used here.
 */
describe('OrdersService (Unit)', () => {
  const line = { productId: 'p1', variantId: 'v1', title: 'Linen Shirt', size: 'M', price: 500, quantity: 2, itemTotal: 1000 };
  let row: any;
  let failInsertItems: boolean;
  let outOfStock: boolean;
  let failShipment: boolean;
  const refundIds = new Set<string>();
  let catalog: any;
  let email: any;
  let service: OrdersService;

  const result = (rows: any[]) => Promise.resolve({ rows });
  const query = jest.fn((sql: string, p: any[] = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    const unpaid = row && ['pending', 'failed'].includes(row.payment_status);
    if (s.startsWith('INSERT INTO orders')) {
      row = {
        id: 'db-1', refunded_amount: 0, order_number: p[0], shipping_address: p[5], items: p[6], total_amount: p[11], payment_method: p[12],
        payment_status: p[13], order_status: p[14], reservation_expires_at: p[15], razorpay_order_id: p[20],
      };
      return result([{ id: 'db-1' }]);
    }
    if (s.startsWith('INSERT INTO order_items') && failInsertItems) return Promise.reject(new Error('database error'));
    if (s.startsWith('DELETE FROM orders')) row = null;
    if (s.startsWith('SELECT * FROM orders WHERE order_number')) return result(row ? [row] : []);
    if (s.includes('reservation_expires_at < NOW()')) return result(unpaid && row.reservation_expires_at ? [row] : []);
    if (s.startsWith('UPDATE orders SET reservation_expires_at = NULL')) {
      if (!row?.reservation_expires_at || (s.includes('payment_status IN') && !unpaid)) return result([]);
      row.reservation_expires_at = null;
      if (s.includes('CASE') && row.order_status === 'created') row.order_status = 'cancelled';
      return result([{ id: row.id }]);
    }
    if (s.startsWith("UPDATE orders SET payment_status = 'paid'")) {
      if (!unpaid) return result([]);
      Object.assign(row, { payment_status: 'paid', order_status: 'confirmed' });
      return result([{ id: row.id }]);
    }
    if (s.startsWith('WITH before AS')) {
      if (row?.payment_status !== 'pending') return result([]);
      const held = Boolean(row.reservation_expires_at);
      Object.assign(row, { payment_status: 'failed', order_status: 'cancelled', reservation_expires_at: null });
      return result([{ held }]);
    }
    if (s.startsWith('WITH current AS')) {
      if (!row || row.order_status === 'cancelled') return result([]);
      const before = { ...row, held: Boolean(row.reservation_expires_at) };
      Object.assign(row, { order_status: 'cancelled', reservation_expires_at: null });
      return result([before]);
    }
    if (s.startsWith('WITH saved AS')) {
      if (refundIds.has(p[1])) return result([]);
      refundIds.add(p[1]);
      row.refunded_amount += p[4];
      row.payment_status = row.refunded_amount >= row.total_amount ? 'refunded' : 'partially_refunded';
    }
    if (s.startsWith('SELECT order_number FROM shipments')) return result(p[0] === 'USED123' ? [{ order_number: 'BT-OTHER' }] : []);
    if (s.startsWith('INSERT INTO shipments')) return failShipment ? Promise.reject(new Error('database error')) : result([{ id: 's1' }]);
    if (s.startsWith("UPDATE orders SET order_status = 'created'")) row.order_status = 'created';
    return result([]);
  });

  const place = (paymentMethod: 'razorpay' | 'cod') =>
    service.createOrder({
      items: [{ productId: 'p1', quantity: 2, size: 'M', title: 'Typed by the browser', price: 1 }],
      shippingAddress: { fullName: 'A Shopper', email: 'a@example.test', phone: '9876543210', pincode: '637408', address: 'x', city: 'y', state: 'z' },
      paymentMethod,
    } as any);
  const pay = (id = 'pay_1') => webhook('payment.captured', id);
  const webhook = (event: string, id: string) =>
    service.handleWebhook(
      { event, payload: { payment: { entity: { id, order_id: 'rzp_1', amount: 100000, notes: { orderNumber: row.order_number } } } } },
      'signature',
      Buffer.from(''),
    );

  beforeEach(() => {
    row = null;
    failInsertItems = false;
    outOfStock = false;
    failShipment = false;
    refundIds.clear();
    query.mockClear();
    catalog = {
      checkStockAvailable: jest.fn(() => true),
      findVariant: jest.fn(async () => ({ id: 'v1' })),
      reserveVariantStock: jest.fn(async () => !outOfStock),
      releaseReservedStock: jest.fn(async () => undefined),
      commitReservedStock: jest.fn(async () => undefined),
      reduceStock: jest.fn(),
      returnStock: jest.fn(async () => undefined),
    };
    email = { sendOrderConfirmation: jest.fn(async () => undefined), sendDispatchNotification: jest.fn(async () => undefined) };
    const fakes: Record<string, any> = {
      razorpayService: {
        createOrder: jest.fn(async () => ({ orderId: 'rzp_1', amount: 100000, currency: 'INR', keyId: 'key' })),
        verifyWebhookSignature: jest.fn(() => true),
      },
      logisticsService: {
        createShipment: jest.fn(async () => ({ courier: 'Shiprocket', awbNumber: 'AWB1001', trackingUrl: 'https://t.example', status: 'manifested' })),
      },
      supabaseService: { isPgConnected: () => true, query },
      cartService: {
        calculateCart: jest.fn(async () => ({
          verifiedItems: [line], subtotal: 1000, discount: 0, shippingFee: 0, finalTotal: 1000, appliedPromotions: [],
        })),
      },
      emailService: email,
      catalogService: catalog,
      promotionsService: { recordRedemption: jest.fn(async () => undefined) },
    };
    service = Object.assign(Object.create(OrdersService.prototype), {
      ...fakes,
      ordersStore: new Map(),
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    });
  });

  it('saves the catalogue product, not the text sent by the browser', async () => {
    await place('cod');
    expect(JSON.parse(row.items)[0]).toMatchObject({ title: 'Linen Shirt', price: 500 });
    expect(catalog.commitReservedStock).toHaveBeenCalledTimes(1);
  });

  it('refuses the order when the stock cannot be held', async () => {
    outOfStock = true;
    await expect(place('cod')).rejects.toMatchObject({ status: 400 });
    expect(row).toBeNull();
    expect(catalog.releaseReservedStock).not.toHaveBeenCalled();
  });

  it('gives the stock back and removes the order when saving fails', async () => {
    failInsertItems = true;
    await expect(place('razorpay')).rejects.toMatchObject({ status: 503 });
    expect(row).toBeNull();
    expect(catalog.releaseReservedStock).toHaveBeenCalledWith('v1', 2);
  });

  it('deducts stock and emails once when the payment is reported twice', async () => {
    await place('razorpay');
    await Promise.all([pay('pay_1'), pay('pay_2')]);
    expect(row).toMatchObject({ payment_status: 'paid', order_status: 'confirmed' });
    expect(catalog.commitReservedStock).toHaveBeenCalledTimes(1);
    expect(email.sendOrderConfirmation).toHaveBeenCalledTimes(1);
  });

  it('ignores a late failure message for a paid order', async () => {
    await place('razorpay');
    await pay();
    await webhook('payment.failed', 'pay_0');
    expect(row).toMatchObject({ payment_status: 'paid', order_status: 'confirmed' });
    expect(catalog.releaseReservedStock).not.toHaveBeenCalled();
  });

  it('gives the stock back once when the payment fails', async () => {
    await place('razorpay');
    await Promise.all([webhook('payment.failed', 'pay_1'), webhook('payment.failed', 'pay_2')]);
    expect(await service.releaseExpiredReservations()).toHaveLength(0);
    expect(catalog.releaseReservedStock).toHaveBeenCalledTimes(1);
    expect(row).toMatchObject({ payment_status: 'failed', order_status: 'cancelled' });
  });

  it('releases expired stock once and cancels the order', async () => {
    await place('razorpay');
    expect(await service.releaseExpiredReservations()).toHaveLength(1);
    expect(await service.releaseExpiredReservations()).toHaveLength(0);
    expect(catalog.releaseReservedStock).toHaveBeenCalledTimes(1);
    expect(row.order_status).toBe('cancelled');
  });

  it('holds a late payment for staff when the stock has gone', async () => {
    await place('razorpay');
    await service.releaseExpiredReservations();
    outOfStock = true;
    await pay();
    expect(row).toMatchObject({ payment_status: 'paid', order_status: 'created' });
    expect(catalog.commitReservedStock).not.toHaveBeenCalled();
    expect(email.sendOrderConfirmation).not.toHaveBeenCalled();
  });

  it('ships paid and cash-on-delivery orders but never an unpaid online order', async () => {
    const { orderNumber } = await place('razorpay');
    await expect(service.fulfillOrder(orderNumber, { awbNumber: 'AWB1001' })).rejects.toMatchObject({ status: 400 });
    await expect(service.updateOrderStatus(orderNumber, 'dispatched')).rejects.toMatchObject({ status: 400 });
    await pay();
    await expect(service.fulfillOrder(orderNumber, { awbNumber: 'AWB1001' })).resolves.toMatchObject({ success: true });
    const cod = await place('cod');
    await expect(service.fulfillOrder(cod.orderNumber, { awbNumber: 'AWB1002' })).resolves.toMatchObject({ success: true });
  });

  const refund = (id: string, rupees: number, event = 'refund.processed') =>
    service.handleWebhook(
      { event, payload: { refund: { entity: { id, amount: rupees * 100, payment_id: 'pay_1' } }, payment: { entity: { id: 'pay_1', order_id: 'rzp_1' } } } },
      'signature',
      Buffer.from(''),
    );

  it('does not tell the customer about a shipment that was refused or not saved', async () => {
    const { orderNumber } = await place('cod');
    await expect(service.fulfillOrder(orderNumber, { awbNumber: 'USED123' })).rejects.toMatchObject({ status: 400 });
    failShipment = true;
    await expect(service.fulfillOrder(orderNumber, { awbNumber: 'AWB1001' })).rejects.toMatchObject({ status: 503 });
    expect(email.sendDispatchNotification).not.toHaveBeenCalled();
  });

  it('returns sold stock once when a confirmed order is cancelled, and keeps it cancelled', async () => {
    const { orderNumber } = await place('cod');
    await Promise.all([service.updateOrderStatus(orderNumber, 'cancelled'), service.updateOrderStatus(orderNumber, 'cancelled')]);
    expect(catalog.returnStock).toHaveBeenCalledTimes(1);
    expect(catalog.returnStock).toHaveBeenCalledWith('v1', 2, orderNumber);
    await expect(service.updateOrderStatus(orderNumber, 'confirmed')).rejects.toMatchObject({ status: 400 });
  });

  it('only releases the hold when an unpaid order is cancelled', async () => {
    const { orderNumber } = await place('razorpay');
    await service.updateOrderStatus(orderNumber, 'cancelled');
    expect(catalog.releaseReservedStock).toHaveBeenCalledTimes(1);
    expect(catalog.returnStock).not.toHaveBeenCalled();
  });

  it('does not put a dispatched parcel back on sale', async () => {
    const { orderNumber } = await place('cod');
    row.order_status = 'dispatched';
    await service.updateOrderStatus(orderNumber, 'cancelled');
    expect(catalog.returnStock).not.toHaveBeenCalled();
  });

  it('counts each refund once and cancels only when all the money is back', async () => {
    await place('razorpay');
    await pay();
    await refund('rfnd_1', 400, 'refund.created');
    expect(row.refunded_amount).toBe(0);
    await refund('rfnd_1', 400);
    await refund('rfnd_1', 400);
    expect(row).toMatchObject({ refunded_amount: 400, payment_status: 'partially_refunded', order_status: 'confirmed' });
    await refund('rfnd_2', 600);
    await refund('rfnd_2', 600);
    expect(row).toMatchObject({ refunded_amount: 1000, payment_status: 'refunded', order_status: 'cancelled' });
    expect(catalog.returnStock).toHaveBeenCalledTimes(1);
  });
});
