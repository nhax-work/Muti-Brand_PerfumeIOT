import type { components } from '@scentstation/contracts';

type RefundAccount = components['schemas']['RefundClaimCreate']['refundAccount'];

export interface ClaimantValues {
  contact: string;
  bankBin: string;
  accountNumber: string;
  accountName: string;
  consent: boolean;
}

/** Phần chung của thân yêu cầu ở cả hai form khiếu nại. */
export function claimantBody(values: ClaimantValues): {
  contact: string;
  refundAccount: RefundAccount;
  consent: true;
} {
  return {
    contact: values.contact.trim(),
    refundAccount: {
      bankBin: values.bankBin,
      accountNumber: values.accountNumber.trim(),
      accountName: values.accountName.trim().toUpperCase(),
    },
    consent: true,
  };
}
