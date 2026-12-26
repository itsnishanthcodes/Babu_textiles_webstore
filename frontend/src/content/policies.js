import { STORE } from '../config/store';

/*
 * DRAFTS. Read every page, fill in the gaps and confirm the marked choices before launch.
 * Text in [[double brackets]] is highlighted on the page: a detail to add or a choice to confirm.
 * Set POLICIES_ARE_DRAFTS to false once the owner has approved them.
 */
export const POLICIES_ARE_DRAFTS = true;
export const POLICY_DATE = '26 December 2026';

const orMissing = (value, label) => value || `[[Add ${label}]]`;

const legalName = orMissing(STORE.legalName, 'the registered business name');
const address = orMissing(STORE.fullAddress, 'the full address with PIN code');
const email = orMissing(STORE.email, 'an email address');
const officer = orMissing(STORE.grievanceOfficer, "the grievance officer's name");

const grievance = {
  heading: 'Complaints',
  body: [
    `Our grievance officer is ${officer}. Phone ${STORE.phone}, email ${email}.`,
    'We acknowledge every complaint within 48 hours and settle it within one month of receiving it.',
  ],
};

export const POLICIES = {
  'privacy-policy': {
    label: 'Privacy policy',
    title: 'Privacy',
    script: 'policy',
    summary: 'What we collect when you shop with us, why we need it, and who sees it.',
    sections: [
      {
        heading: 'Who we are',
        body: [`This website is run by ${legalName}, trading as ${STORE.name}, at ${address}.`],
      },
      {
        heading: 'What we collect',
        list: [
          'Your name, mobile number, email and delivery address when you place an order.',
          'What you ordered, how you paid and the status of the payment.',
          'What you write in the contact form, a review, or an exchange request, and your email if you join the newsletter.',
          'A random number stored in your browser that lets us count visitors and items added to the bag. We do not store your IP address with these counts, and we skip them if your browser asks not to be tracked.',
        ],
      },
      {
        heading: 'What we use it for',
        list: [
          'To pack, deliver and support your order, and to send order and dispatch emails.',
          'To answer your questions and handle exchanges and refunds.',
          'To prevent fraud and misuse of the website.',
          'To send offers, only if you joined the newsletter. Ask us at any time and we will remove you.',
        ],
      },
      {
        heading: 'Who we share it with',
        body: ['We do not sell your details. We share only what is needed with:'],
        list: [
          'Razorpay, which processes online payments. Your card, UPI and bank details go to Razorpay and are never stored by us.',
          'The courier, Shiprocket or Delhivery, which receives your name, address and phone number.',
          'Brevo, which sends our emails.',
          'The companies that host our website and database: Cloudflare, Render and Supabase. They may keep data on servers outside India.',
          'Government authorities, when the law requires it.',
        ],
      },
      {
        heading: 'In your browser',
        body: [
          'We use browser storage to remember your bag, wishlist and settings. Clearing your browser data removes it.',
        ],
      },
      {
        heading: 'How long we keep it',
        body: [
          'We keep order and invoice records for as long as tax law requires, and contact messages for [[confirm: 12 months]].',
        ],
      },
      {
        heading: 'Your choices',
        body: [
          `You can ask to see, correct or delete your details, or withdraw your consent, by calling ${STORE.phone} or writing to ${email}. We may need to keep records that the law requires.`,
          'If you are under 18, please order with a parent or guardian.',
        ],
      },
      grievance,
    ],
  },
  terms: {
    label: 'Terms and conditions',
    title: 'Terms and',
    script: 'conditions',
    summary: 'The terms that apply when you use this website or place an order.',
    sections: [
      {
        heading: 'Who you are buying from',
        body: [
          `${STORE.name} is run by ${legalName}, ${address}. Phone ${STORE.phone}, email ${email}.`,
          `GSTIN: ${orMissing(STORE.gstin, 'the GSTIN, or remove this line if not registered')}`,
        ],
      },
      {
        heading: 'Products and prices',
        body: [
          'Prices are in Indian rupees and [[confirm: include GST]]. Any delivery charge is shown before you pay.',
          'We photograph fabrics as faithfully as we can, but colours can look slightly different on your screen. Handloom pieces have small natural variations.',
          'If we list a wrong price by mistake, we will tell you before dispatch. You can then accept the correct price or cancel for a full refund.',
        ],
      },
      {
        heading: 'Orders',
        body: [
          'We confirm your order by email. We may cancel an order if an item is out of stock, the address cannot be served, or we suspect misuse. If you have paid, we refund the full amount.',
          `To cancel an order yourself, call ${STORE.phone} before it is dispatched.`,
        ],
      },
      {
        heading: 'Payment',
        body: [
          'You can pay online through Razorpay or choose cash on delivery where it is offered. Please keep the exact amount ready for cash on delivery.',
        ],
      },
      {
        heading: 'Offers and coupons',
        body: ['Each coupon has its own conditions. Coupons cannot be exchanged for cash.'],
      },
      {
        heading: 'Reviews',
        body: ['Please review only what you bought, and be honest and respectful. We may decline reviews that are abusive or false.'],
      },
      {
        heading: 'Law',
        body: [
          'Indian law applies to these terms. Disputes go to the courts of [[confirm: Namakkal, Tamil Nadu]]. This does not take away your rights as a consumer.',
        ],
      },
      grievance,
    ],
  },
  'refund-policy': {
    label: 'Exchange and refund policy',
    title: 'Exchange and',
    script: 'refund policy',
    summary: 'You have 7 days from delivery to ask for an exchange.',
    sections: [
      {
        heading: 'Size exchange',
        body: ['If the size is not right, ask for an exchange within 7 days of delivery.'],
        list: [
          'The item must be unused and unwashed, with its tags on.',
          'If your size is out of stock, you can choose another item or [[confirm: a refund]].',
          'Delivery charge for the exchange: [[confirm: free]].',
          'These cannot be exchanged for size: [[confirm: innerwear, cut or stitched fabric]].',
        ],
      },
      {
        heading: 'Damaged, faulty or wrong item',
        body: [
          `Call ${STORE.phone} within [[confirm: 7 days]] of delivery and share a photo of the item. We will collect it free of charge and send a replacement or refund the full amount, whichever you prefer.`,
        ],
      },
      {
        heading: 'Cancelling an order',
        body: ['You can cancel free of charge until the order is dispatched. If you have already paid, we refund the full amount.'],
      },
      {
        heading: 'How refunds are paid',
        list: [
          'Online payments go back to the card, UPI or bank account you paid with. After we issue the refund, it usually takes 5 to 7 working days to reach you.',
          'Cash on delivery orders are refunded [[confirm: by UPI or bank transfer]].',
          'We issue the refund within [[confirm: 2 working days]] of receiving the item or of your cancellation.',
        ],
      },
      {
        heading: 'How to ask',
        body: [`Call ${STORE.phone} (${STORE.hours}) or use the contact page. Please keep your order number ready.`],
      },
      grievance,
    ],
  },
  'shipping-policy': {
    label: 'Shipping policy',
    title: 'Shipping',
    script: 'policy',
    summary: 'Where we deliver, how long it takes and what it costs.',
    sections: [
      {
        heading: 'Delivery charge',
        body: ['Delivery is free on orders of ₹499 or more. Below that, it costs ₹49.'],
      },
      {
        heading: 'Delivery time',
        body: ['We dispatch within one working day. After dispatch, delivery usually takes:'],
        list: ['Tamil Nadu: 1 to 2 days', 'Major cities: 2 to 3 days', 'Rest of India: 3 to 5 days'],
      },
      {
        heading: 'Delays',
        body: [
          `Festivals, weather and remote PIN codes can add a few days. If your order has not arrived [[confirm: 10 days]] after dispatch, call ${STORE.phone} and we will trace it, send it again or refund you.`,
        ],
      },
      {
        heading: 'Tracking',
        body: ['We email you the courier tracking number at dispatch. You can also use the Track order page with your order number and mobile number.'],
      },
      {
        heading: 'On delivery',
        body: ['If the parcel looks open or damaged, please refuse it or take photos before you open it, then call us.'],
      },
      {
        heading: 'Where we deliver',
        body: ['We deliver across India. We do not ship to other countries at present.'],
      },
      grievance,
    ],
  },
};
