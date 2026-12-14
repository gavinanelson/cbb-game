import type { EconomyView } from "@cbb/contracts";

type EconomyAgreement = EconomyView["agreements"][number];

export interface EconomyAgreementEligibility {
  completedYears: number;
  paymentAmount: number;
  payable: boolean;
  paymentReason: string;
  quoteable: boolean;
  yearIndex: number;
}

export function economyAgreementEligibility(
  view: EconomyView,
  agreement: EconomyAgreement
): EconomyAgreementEligibility {
  const termYears = Math.min(
    agreement.terms.institutional_annual.length,
    agreement.terms.collective_annual.length
  );
  const rawYearIndex = view.currentSeason - agreement.start_season;
  const yearIndex = Math.max(0, Math.min(rawYearIndex, termYears));
  const withinCurrentTerm = rawYearIndex >= 0 && rawYearIndex < termYears;
  const sameProgram = agreement.program_id === view.programId;
  const active = agreement.status === "active";
  const alreadyPaid = agreement.paid_year_indices.includes(rawYearIndex);
  const paymentAmount = withinCurrentTerm
    ? agreement.terms.institutional_annual[rawYearIndex]! +
      agreement.terms.collective_annual[rawYearIndex]!
    : 0;
  const paymentReason = !sameProgram
    ? "Agreement belongs to a different program ledger."
    : !active
      ? `Agreement is ${agreement.status}; only active obligations can be paid.`
      : !withinCurrentTerm
        ? "The current season is outside this agreement term."
        : alreadyPaid
          ? `Season ${view.currentSeason} has already been paid.`
          : "The current-season installment is due now.";
  return {
    completedYears: yearIndex,
    paymentAmount,
    payable: sameProgram && active && withinCurrentTerm && !alreadyPaid,
    paymentReason,
    quoteable: sameProgram && active,
    yearIndex: rawYearIndex
  };
}
