export const BANK_TRANSFER_CURRENCY = 'BDT' as const;
export type BankTransferCurrency = typeof BANK_TRANSFER_CURRENCY;

export type BankTransferProposalInput = {
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  currency: BankTransferCurrency;
  shopId: string;
  requestedBy: string;
  approvedBy?: string | null;
};

export type BankTransferProposalStatus = 'PROPOSED' | 'APPROVED';

export type BankTransferProposal = {
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  currency: BankTransferCurrency;
  shopId: string;
  requestedBy: string;
  approvedBy: string | null;
  status: BankTransferProposalStatus;
};

export type BankTransferLeg = {
  shopId: string;
  accountId: string;
  direction: 'DEBIT' | 'CREDIT';
  amountMinor: number;
  currency: BankTransferCurrency;
};

export type BankTransferExecutionIntent = {
  kind: 'INTERNAL_BANK_TRANSFER';
  shopId: string;
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  currency: string;
  requestedBy: string;
  approvedBy: string;
  legs: readonly [BankTransferLeg, BankTransferLeg];
};

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`BANK_TRANSFER_INVALID_${label}`);
  }
  return value.trim();
}

function assertAmountMinor(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error('BANK_TRANSFER_INVALID_AMOUNT_MINOR');
  }
  return value;
}

function assertCurrency(value: unknown): BankTransferCurrency {
  if (value !== BANK_TRANSFER_CURRENCY) {
    throw new Error('BANK_TRANSFER_INVALID_CURRENCY');
  }
  return value;
}

function normalizeApprovedBy(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error('BANK_TRANSFER_INVALID_APPROVED_BY');
  }
  return value.trim();
}

export function validateBankTransferProposal(input: BankTransferProposalInput): BankTransferProposal {
  const shopId = assertNonEmptyString(input.shopId, 'SHOP_ID');
  const fromAccountId = assertNonEmptyString(input.fromAccountId, 'FROM_ACCOUNT_ID');
  const toAccountId = assertNonEmptyString(input.toAccountId, 'TO_ACCOUNT_ID');
  if (fromAccountId === toAccountId) {
    throw new Error('BANK_TRANSFER_SAME_ACCOUNT');
  }
  const amountMinor = assertAmountMinor(input.amountMinor);
  const currency = assertCurrency(input.currency);
  const requestedBy = assertNonEmptyString(input.requestedBy, 'REQUESTED_BY');
  const approvedBy = normalizeApprovedBy(input.approvedBy);
  return {
    fromAccountId,
    toAccountId,
    amountMinor,
    currency,
    shopId,
    requestedBy,
    approvedBy,
    status: approvedBy ? 'APPROVED' : 'PROPOSED'
  };
}

export function planBankTransferLegs(proposal: BankTransferProposal): readonly [BankTransferLeg, BankTransferLeg] {
  // Pure contract only: two linked legs for later posting handoff; no DB, no posting.
  return [
    {
      shopId: proposal.shopId,
      accountId: proposal.fromAccountId,
      direction: 'DEBIT',
      amountMinor: proposal.amountMinor,
      currency: proposal.currency
    },
    {
      shopId: proposal.shopId,
      accountId: proposal.toAccountId,
      direction: 'CREDIT',
      amountMinor: proposal.amountMinor,
      currency: proposal.currency
    }
  ] as const;
}

export function authorizeBankTransferExecution(
  input: BankTransferProposalInput | BankTransferProposal
): BankTransferExecutionIntent {
  const proposal = validateBankTransferProposal(input);
  if (proposal.status !== 'APPROVED' || !proposal.approvedBy) {
    throw new Error('BANK_TRANSFER_UNAPPROVED_EXECUTION');
  }
  if (proposal.approvedBy === proposal.requestedBy) {
    // Fail-closed: maker-checker separation for internal transfer execution.
    throw new Error('BANK_TRANSFER_SELF_APPROVAL_FORBIDDEN');
  }
  return {
    kind: 'INTERNAL_BANK_TRANSFER',
    shopId: proposal.shopId,
    fromAccountId: proposal.fromAccountId,
    toAccountId: proposal.toAccountId,
    amountMinor: proposal.amountMinor,
    currency: proposal.currency,
    requestedBy: proposal.requestedBy,
    approvedBy: proposal.approvedBy,
    legs: planBankTransferLegs(proposal)
  };
}
