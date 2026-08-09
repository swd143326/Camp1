import axios from "axios";
import crypto from "crypto";
import { env } from "../config/env";

const tapClient = axios.create({
  baseURL: env.TAP_BASE_URL,
  headers: {
    Authorization: `Bearer ${env.TAP_SECRET_KEY}`,
    "Content-Type": "application/json",
  },
});

interface CreateChargeParams {
  bookingId: string;
  amount: number;
  currency?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
}

export async function createTapCharge(params: CreateChargeParams) {
  const redirectUrl = `${env.APP_BASE_URL}/booking/payment-callback?bookingId=${params.bookingId}`;

  const payload = {
    amount: params.amount,
    currency: params.currency || "SAR",
    threeDSecure: true,
    save_card: false,
    description: `حجز مخيم - Booking #${params.bookingId}`,
    reference: {
      transaction: params.bookingId,
      order: params.bookingId,
    },
    customer: {
      first_name: params.customerName,
      phone: {
        country_code: "966",
        number: params.customerPhone,
      },
      email: params.customerEmail,
    },
    source: { id: "src_all" },
    redirect: { url: redirectUrl },
    post: { url: `${env.APP_BASE_URL}/api/webhooks/tap` },
  };

  const { data } = await tapClient.post("/charges", payload);

  return {
    chargeId: data.id as string,
    paymentUrl: data.transaction?.url as string,
    status: data.status as string,
    raw: data,
  };
}

export async function retrieveTapCharge(chargeId: string) {
  const { data } = await tapClient.get(`/charges/${chargeId}`);
  return data;
}

export function verifyTapWebhookSignature(rawBody: string, signatureHeader?: string): boolean {
  if (!env.TAP_WEBHOOK_SECRET) {
    return true;
  }
  if (!signatureHeader) return false;

  const expected = crypto
    .createHmac("sha256", env.TAP_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
}
