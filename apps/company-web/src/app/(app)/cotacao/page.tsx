'use client';

import { DeliveryQuoteCalculator } from '@/components/operations/delivery-quote-calculator';
import { session } from '@/lib/session';

export default function CompanyQuotePage() {
  const token = session.getToken() ?? '';
  return <DeliveryQuoteCalculator token={token} />;
}
