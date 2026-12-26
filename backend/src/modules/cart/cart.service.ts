import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { CalculateCartDto, CartItemDto } from './dto/calculate-cart.dto';
import { LogisticsService, PincodeCheckResult } from '../../services/logistics/logistics.service';
import { PromotionsService } from '../promotions/promotions.service';
import { CatalogService, ClothingProductItem, ProductVariantItem } from '../catalog/catalog.service';
import { SupabaseService } from '../../services/supabase/supabase.service';
import { AppliedPromotion, CartEvaluationItem } from '../promotions/promotions.interface';

export interface CartValidationResult {
  isValid: boolean;
  warnings: string[];
  errors: string[];
  items: {
    productId: string;
    variantId?: string;
    sku?: string;
    title: string;
    size?: string;
    color?: string;
    price: number;
    requestedQuantity: number;
    inStock: boolean;
    availableStock: number;
    priceChanged: boolean;
    previousPrice?: number;
  }[];
  pricing: CartCalculationResult;
}

export interface CartCalculationResult {
  subtotal: number;
  discount: number;
  appliedPromotions: AppliedPromotion[];
  couponApplied: {
    code: string;
    description: string;
    discountAmount: number;
  } | null;
  couponError?: string;
  shippingFee: number;
  isFreeShipping: boolean;
  freeShippingThreshold: number;
  amountNeededForFreeShipping: number;
  finalTotal: number;
  estimatedDeliveryDate?: string;
  logisticsInfo?: PincodeCheckResult;
  verifiedItems: {
    productId: string;
    variantId?: string;
    sku?: string;
    title: string;
    handle: string;
    category: string;
    price: number;
    originalPrice: number;
    quantity: number;
    size?: string;
    color?: string;
    image?: string;
    itemTotal: number;
  }[];
}

interface ResolvedLine {
  product?: ClothingProductItem;
  variant?: ProductVariantItem;
  size?: string;
  color?: string;
  /** Set when the line cannot be bought; safe to show to the customer. */
  error?: string;
}

@Injectable()
export class CartService {
  private readonly logger = new Logger(CartService.name);
  private readonly FREE_SHIPPING_THRESHOLD = 499;

  constructor(
    private readonly logisticsService: LogisticsService,
    private readonly promotionsService: PromotionsService,
    private readonly catalogService: CatalogService,
    private readonly supabaseService: SupabaseService,
  ) {}

  /**
   * Turns one cart line from the browser into a real, published product and variant.
   * Only the product id, size, colour and quantity are used; everything else about the line
   * (title, price, photo, variant id) must come from the result, never from the browser.
   */
  private async resolveLine(raw: CartItemDto): Promise<ResolvedLine> {
    const product = await this.catalogService.getProductById(String(raw.productId));
    if (!product) {
      return { error: 'An item in your bag is no longer sold. Please remove it and try again.' };
    }
    if (product.status && product.status !== 'published') {
      return { product, error: `"${product.title}" is currently unavailable for purchase.` };
    }

    const norm = (v: unknown) => String(v ?? '').trim().toUpperCase();
    const size = norm(raw.size);
    const allVariants = Array.isArray(product.variants) ? product.variants : [];

    if (allVariants.length === 0) {
      const sizes = Array.isArray(product.sizes) ? product.sizes : [];
      const match = sizes.find((s) => norm(s) === size);
      // One-size products: the checkout may send a default size such as "M".
      if (!match && sizes.length > 1 && size) {
        return { product, error: `"${product.title}" is not available in size ${raw.size}.` };
      }
      return { product, size: match ?? (sizes.length === 1 ? sizes[0] : undefined) };
    }

    const active = allVariants.filter((v) => v.isActive !== false);
    const oneSize = new Set(allVariants.map((v) => norm(v.size))).size === 1;
    let options = oneSize ? active : active.filter((v) => norm(v.size) === size);
    if (options.length === 0) {
      return {
        product,
        error: size
          ? `"${product.title}" is not available in size ${raw.size}.`
          : `Please choose a size for "${product.title}".`,
      };
    }

    const isPlain = (v: ProductVariantItem) => !norm(v.color) || norm(v.color) === 'STANDARD';
    const oneColor = new Set(allVariants.map((v) => norm(v.color))).size === 1;
    const color = norm(raw.color);
    if (color && !oneColor) {
      const exact = options.filter((v) => norm(v.color) === color);
      options = exact.length > 0 ? exact : options.filter(isPlain);
      if (options.length === 0) {
        return {
          product,
          error: `"${product.title}" is not available in ${raw.color}, size ${raw.size}. Please choose another colour or size.`,
        };
      }
    }

    // A variant id or SKU only chooses between variants that already fit the size and colour.
    const variant =
      options.find((v) => raw.variantId && v.id === raw.variantId) ||
      options.find((v) => raw.sku && norm(v.sku) === norm(raw.sku)) ||
      [...options].sort((a, b) => (b.availableStock || 0) - (a.availableStock || 0))[0];

    return { product, variant, size: variant.size, color: isPlain(variant) ? undefined : variant.color };
  }

  async calculateCart(dto: CalculateCartDto): Promise<CartCalculationResult> {
    const verifiedItems: CartCalculationResult['verifiedItems'] = [];

    // 1. Authoritative Price Verification: Never trust client-supplied prices!
    for (const raw of dto.items || []) {
      const { product, variant, size, color, error } = await this.resolveLine(raw);
      if (error || !product) throw new BadRequestException(error);

      const quantity = Math.max(1, Math.floor(Number(raw.quantity)) || 1);
      const price = Number(variant?.price || product.price);
      verifiedItems.push({
        productId: product.id,
        variantId: variant?.id,
        sku: variant?.sku || product.sku,
        title: product.title,
        handle: product.handle,
        category: product.category,
        price,
        originalPrice: Number(variant?.originalPrice || variant?.price || product.originalPrice || product.price),
        quantity,
        size,
        color,
        image: product.featuredImage || product.images?.[0],
        itemTotal: price * quantity,
      });
    }
    const evaluationItems: CartEvaluationItem[] = verifiedItems.map(({ itemTotal: _total, ...item }) => item);

    const subtotal = verifiedItems.reduce((acc, it) => acc + it.itemTotal, 0);

    // 2. Centralized Promotion Engine Evaluation
    const promoResult = await this.promotionsService.evaluatePromotions({
      items: evaluationItems,
      couponCode: dto.couponCode,
      paymentMethod: dto.paymentMethod,
      customerEmail: dto.customerEmail,
      customerPhone: dto.customerPhone,
      shippingPincode: dto.pincode,
    });

    const discount = promoResult.totalDiscount;
    const couponApplied = promoResult.couponApplied;
    const couponError = promoResult.couponError;
    const appliedPromotions = promoResult.appliedPromotions;

    // 3. Shipping Fee Calculations
    const isFreeShipping = subtotal >= this.FREE_SHIPPING_THRESHOLD;
    const shippingFee = isFreeShipping ? 0 : 49;
    const amountNeededForFreeShipping = Math.max(0, this.FREE_SHIPPING_THRESHOLD - subtotal);

    // 4. Logistics & Pincode Serviceability
    let logisticsInfo: PincodeCheckResult | undefined = undefined;
    let estimatedDeliveryDate: string | undefined = undefined;

    if (dto.pincode && dto.pincode.length === 6) {
      logisticsInfo = await this.logisticsService.checkServiceability(dto.pincode, subtotal);
      if (logisticsInfo.options.length > 0) {
        estimatedDeliveryDate = logisticsInfo.options[0].deliveryDate;
      }
    }

    // 5. Final Authoritative Total
    const finalTotal = Math.max(0, subtotal - discount + shippingFee);

    return {
      subtotal,
      discount,
      appliedPromotions,
      couponApplied,
      couponError,
      shippingFee,
      isFreeShipping,
      freeShippingThreshold: this.FREE_SHIPPING_THRESHOLD,
      amountNeededForFreeShipping,
      finalTotal,
      estimatedDeliveryDate,
      logisticsInfo,
      verifiedItems,
    };
  }

  /* =========================================================================
     SERVER-SIDE CART VALIDATION & INVENTORY INTEGRITY
  ========================================================================= */

  /**
   * Validates cart items against real-time catalog stock, prices, and status.
   * Returns authoritative pricing alongside warnings and validation status.
   */
  async validateCart(dto: CalculateCartDto): Promise<CartValidationResult> {
    const rawItems = dto.items || [];
    const validatedItems: CartValidationResult['items'] = [];
    const warnings: string[] = [];
    const errors: string[] = [];
    let isValid = true;

    const buyable: CartItemDto[] = [];

    for (const raw of rawItems) {
      const { product, variant: matched, size, color, error } = await this.resolveLine(raw);
      const reqQty = Math.max(1, Math.floor(Number(raw.quantity)) || 1);

      if (error || !product) {
        isValid = false;
        errors.push(error || 'An item in your bag is no longer sold.');
        validatedItems.push({
          productId: product?.id || raw.productId,
          title: product?.title || raw.title || 'Apparel Item',
          size: raw.size,
          color: raw.color,
          price: product ? Number(product.price) : 0,
          requestedQuantity: reqQty,
          inStock: false,
          availableStock: 0,
          priceChanged: false,
        });
        continue;
      }
      buyable.push(raw);

      // Check variant stock
      const variant = matched
        ? await this.catalogService.findVariant(product.id, matched.size, matched.color)
        : null;
      let availableStock = 50; // fallback if no variant inventory enabled
      const authPrice = Number(matched?.price || product.price);

      if (variant) {
        availableStock = Math.max(0, Number(variant.stockQuantity) - Number(variant.reservedQuantity || 0));
      } else if (!product.inStock) {
        availableStock = 0;
      }

      let inStock = true;
      if (availableStock <= 0) {
        isValid = false;
        inStock = false;
        errors.push(`"${product.title}" (${size || 'Standard'}) is out of stock.`);
      } else if (availableStock < reqQty) {
        isValid = false;
        inStock = false;
        errors.push(`"${product.title}" (${size || 'Standard'}) only has ${availableStock} unit(s) available.`);
      }

      // Price change check
      let priceChanged = false;
      if (raw.price !== undefined && Math.abs(Number(raw.price) - authPrice) > 0.01) {
        priceChanged = true;
        warnings.push(`Price for "${product.title}" has updated from ₹${raw.price} to ₹${authPrice}.`);
      }

      validatedItems.push({
        productId: product.id,
        variantId: variant?.id,
        sku: variant?.sku || product.sku,
        title: product.title,
        size,
        color,
        price: authPrice,
        requestedQuantity: reqQty,
        inStock,
        availableStock,
        priceChanged,
        previousPrice: priceChanged ? Number(raw.price) : undefined,
      });
    }

    const pricing = await this.calculateCart({ ...dto, items: buyable });

    return {
      isValid,
      warnings,
      errors,
      items: validatedItems,
      pricing,
    };
  }

  /* =========================================================================
     PERSISTENT CART SESSIONS (Guest & Customer Cart Syncing)
  ========================================================================= */

  async saveCartSession(
    sessionId: string,
    items: any[],
    customerEmail?: string,
    couponCode?: string,
  ) {
    if (!this.supabaseService.isPgConnected()) {
      return { success: true, sessionId, items };
    }

    const res = await this.supabaseService.query(
      `INSERT INTO cart_sessions (session_id, items, customer_email, coupon_code, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (session_id) DO UPDATE SET
         items = EXCLUDED.items,
         customer_email = COALESCE(EXCLUDED.customer_email, cart_sessions.customer_email),
         coupon_code = COALESCE(EXCLUDED.coupon_code, cart_sessions.coupon_code),
         updated_at = NOW()
       RETURNING *`,
      [sessionId, JSON.stringify(items), customerEmail || null, couponCode || null],
    );

    return res.rows[0];
  }

  async getCartSession(sessionId: string) {
    if (!this.supabaseService.isPgConnected()) {
      return null;
    }

    const res = await this.supabaseService.query<any>(
      `SELECT session_id as "sessionId", items, customer_email as "customerEmail", coupon_code as "couponCode", updated_at as "updatedAt"
       FROM cart_sessions
       WHERE session_id = $1 AND expires_at > NOW()`,
      [sessionId],
    );

    return res.rows[0] || null;
  }

  async mergeCartSessions(guestSessionId: string, customerEmail: string) {
    if (!this.supabaseService.isPgConnected()) {
      return { success: true };
    }

    const guestCart = await this.getCartSession(guestSessionId);
    if (!guestCart || !Array.isArray(guestCart.items) || guestCart.items.length === 0) {
      return { success: true, message: 'No guest items to merge' };
    }

    // Find customer's active cart session if exists
    const custRes = await this.supabaseService.query<any>(
      `SELECT session_id as "sessionId", items, coupon_code as "couponCode"
       FROM cart_sessions
       WHERE customer_email = $1 AND expires_at > NOW()
       ORDER BY updated_at DESC LIMIT 1`,
      [customerEmail],
    );

    let mergedItems = [...guestCart.items];
    let coupon = guestCart.couponCode;

    if (custRes.rows[0]) {
      const custItems = custRes.rows[0].items || [];
      coupon = coupon || custRes.rows[0].couponCode;

      // Merge items: sum quantities for matching product_id and size
      for (const cItem of custItems) {
        const existing = mergedItems.find(
          (m) => m.productId === cItem.productId && m.size === cItem.size,
        );
        if (existing) {
          existing.quantity = (existing.quantity || 1) + (cItem.quantity || 1);
        } else {
          mergedItems.push(cItem);
        }
      }
    }

    // Update customer cart session
    await this.saveCartSession(guestSessionId, mergedItems, customerEmail, coupon);
    return { success: true, items: mergedItems };
  }
}
