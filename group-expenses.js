export const GROUP_LIMIT=20;
export const PAYMENT_LIMIT=1000;
export const MAX_EXPENSE_USD=100000000;
export const MAX_GROUP_CENTS=MAX_EXPENSE_USD*100*1000;

export function validSplit(payer, participants, members) {
  const keys=new Set(members.map(member=>member.key));
  return keys.has(payer) && Array.isArray(participants) && participants.length>0 &&
    participants.length<=keys.size && new Set(participants).size===participants.length &&
    participants.every(id=>keys.has(id));
}

export function groupLedger(trip) {
  const members=trip.groupMembers ?? [];
  const rows=members.map(member=>({...member,paid:0,share:0,balance:0}));
  const byId=new Map(rows.map(row=>[row.key,row]));
  let sharedCount=0, sharedCents=0;
  for(const expense of trip.expenses ?? []) {
    if(!expense.split || !validSplit(expense.split.payer,expense.split.participants,members))continue;
    const cents=Math.round(expense.amount*100);
    if(!Number.isSafeInteger(cents) || cents<=0 || cents>MAX_EXPENSE_USD*100)continue;
    const {payer,participants}=expense.split;
    byId.get(payer).paid+=cents;
    sharedCount++;
    sharedCents+=cents;
    // Assign spare cents in the order saved with the expense.
    const each=Math.floor(cents/participants.length), remainder=cents%participants.length;
    participants.forEach((id,index)=>{byId.get(id).share+=each+(index<remainder?1:0);});
  }
  for(const row of rows)row.balance=row.paid-row.share;
  for(const payment of trip.groupPayments ?? []) {
    const from=byId.get(payment.from), to=byId.get(payment.to);
    if(!from || !to || from===to || !Number.isSafeInteger(payment.cents) || payment.cents<=0)continue;
    from.balance+=payment.cents;
    to.balance-=payment.cents;
  }

  const debtors=rows.filter(row=>row.balance<0).map(row=>({key:row.key,cents:-row.balance}));
  const creditors=rows.filter(row=>row.balance>0).map(row=>({key:row.key,cents:row.balance}));
  const transfers=[];
  let debtor=0, creditor=0;
  while(debtor<debtors.length && creditor<creditors.length) {
    const from=debtors[debtor], to=creditors[creditor], cents=Math.min(from.cents,to.cents);
    transfers.push({from:from.key,to:to.key,cents});
    from.cents-=cents;to.cents-=cents;
    if(!from.cents)debtor++;
    if(!to.cents)creditor++;
  }
  return {rows,transfers,sharedCount,sharedCents};
}

export function memberInUse(trip,id) {
  return (trip.expenses ?? []).some(expense=>expense.split && (expense.split.payer===id || expense.split.participants.includes(id))) ||
    (trip.groupPayments ?? []).some(payment=>payment.from===id || payment.to===id);
}
