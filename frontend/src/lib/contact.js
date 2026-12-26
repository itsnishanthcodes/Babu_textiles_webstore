import { API_BASE } from '../config/api';
import { STORE } from '../config/store';

/** Sends to the shop. Throws an Error with a message for the customer when it was not delivered. */
async function post(path, body) {
  const fallback = `We could not send this. Please call us on ${STORE.phone}.`;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(fallback);
  }
  if (res.ok) return;
  if (res.status === 400) {
    const data = await res.json().catch(() => ({}));
    throw new Error([].concat(data.message || fallback)[0]);
  }
  throw new Error(fallback);
}

export const sendContactMessage = (form) => post('/contact', form);
export const joinNewsletter = (email) => post('/contact/newsletter', { email });
