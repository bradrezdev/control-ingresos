import type { Card } from "@/db/schemas/card";
import type { Transaction } from "@/db/schemas/transaction";
import { filterTransactions } from "./filterTransactions";
import { isInternal } from "@/engine/planning";
import type { FilterState } from "./types";

export interface ComputePeriodStatsInput {
  transactions: Transaction[];
  cards: Card[];
  monthIso: string;
  filters: FilterState;
  currency?: string;
}

export interface PeriodStats {
  spent: number;
  received: number;
  msiCount: number;
}

export function computePeriodStats(input: ComputePeriodStatsInput): PeriodStats {
  // The tiles describe purchases and receipts over the exact same range,
  // search, currency and account as the list, independent of quick filter.
  const rows=filterTransactions({...input,filters:{...input.filters,quick:"all",msiView:"purchase"}});
  let spent=0,received=0,msiCount=0;
  for(const {tx} of rows){
    if(isInternal(tx.category))continue;
    if(tx.type==="income")received+=tx.amount;
    else {spent+=tx.amount;if(tx.type==="expense_msi")msiCount++;}
  }
  return {spent,received,msiCount};
}
