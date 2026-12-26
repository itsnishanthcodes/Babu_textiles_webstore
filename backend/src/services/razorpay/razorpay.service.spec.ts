import { RazorpayService } from './razorpay.service';

describe('RazorpayService webhook secret', () => {
  const env = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = env;
  });

  const create = (secret: string) =>
    new RazorpayService({
      get: (key: string) =>
        ({ RAZORPAY_KEY_ID: 'rzp_test_unit', RAZORPAY_KEY_SECRET: 'unit-test-only', RAZORPAY_WEBHOOK_SECRET: secret })[key],
    } as any);

  it('refuses a short secret in production', () => {
    process.env.NODE_ENV = 'production';
    expect(() => create('short')).toThrow();
    expect(() => create('x1'.repeat(20))).not.toThrow();
  });

  it('starts without a secret but refuses every webhook', () => {
    process.env.NODE_ENV = 'production';
    expect(create('').verifyWebhookSignature(Buffer.from('{}'), 'anything')).toBe(false);
  });
});
