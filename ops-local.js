const cleanDate=value=>/^\d{4}-\d\d-\d\d$/.test(value) && new Date(Date.parse(value)).toJSON()?.slice(0,10)===value;
const categories=new Map([['flight','flight'],['flights','flight'],['hotel','hotel'],['stay','hotel'],['transfer','transfer'],['activity','activity'],['visa','visa']]);
const fields=[
  ['category',/^(?:category|service|type)\s*:\s*(.+)$/i,value=>categories.get(value.toLowerCase())],
  ['origin',/^(?:from|origin|pickup)\s*:\s*([a-z]{3})$/i],
  ['destination',/^(?:to|destination|dropoff)\s*:\s*([a-z]{2,3})$/i],
  ['start',/^(?:date|start|depart(?:ure)?|arrival|check[ -]?in)\s*:\s*(\d{4}-\d\d-\d\d)$/i],
  ['end',/^(?:end|return|check[ -]?out)\s*:\s*(\d{4}-\d\d-\d\d)$/i],
  ['party',/^(?:travelers|travellers|adults|guests|party|passengers)\s*:\s*(\d{1,2})$/i],
  ['currency',/^currency\s*:\s*([a-z]{3})$/i],
  ['nationality',/^(?:nationality|passport country)\s*:\s*([a-z]{2})$/i],
  ['pickupTime',/^pickup time\s*:\s*([0-9]{2}:[0-9]{2})$/i],
];
export function extractQuote(text) {
  const values={}, conflicts=[];
  const lines=text.slice(0,8000).split(/\r?\n/).map(line=>line.trim());
  for(const [key,pattern,convert=value=>value.toUpperCase()] of fields) {
    const candidates=new Set(lines.map(line=>pattern.exec(line)?.[1]).filter(Boolean).map(convert).filter(Boolean));
    if(candidates.size===1)values[key]=[...candidates][0];
    if(candidates.size>1)conflicts.push(key);
  }
  // Common one-line requests; conflicting details always require a staff choice.
  const inline=lines.map(line=>/^(?:subject\s*:\s*)?(?:please quote\s+)?flights?\s+([a-z]{3})\s*(?:-|→|to)\s*([a-z]{3})\s+(\d{4}-\d\d-\d\d)\s+for\s+(\d{1,2})(?:\s+(?:adults|travelers|travellers))?(?:\s+in\s+([a-z]{3}))?\s*[.!]?$/i.exec(line)).filter(Boolean);
  for(const match of inline) {
    const candidates={category:'flight',origin:match[1].toUpperCase(),destination:match[2].toUpperCase(),start:match[3],party:match[4],currency:match[5]?.toUpperCase()};
    for(const [key,value] of Object.entries(candidates)) {
      if(value && !conflicts.includes(key)) {
        if(values[key] && values[key]!==value) {
          delete values[key];
          conflicts.push(key);
        } else values[key]=value;
      }
    }
  }
  return {values,conflicts};
}

const clauses=[
  ['Cancellation and refunds',/cancel|refund|non[- ]refundable|no[- ]show/i],
  ['Pricing and payment',/payment|deposit|price|rate|tax|surcharge|currency/i],
  ['Deadlines and release dates',/deadline|release|cut[- ]?off|due|valid until/i],
  ['Obligations and exceptions',/liabilit|responsib|exception|minimum|force majeure|change/i],
];
export function contractHighlights(text) {
  const lines=text.slice(0,24000).split(/\r?\n/).map((line,index)=>({line:index+1,text:line.trim()})).filter(row=>row.text);
  return clauses.map(([topic,pattern])=>({topic,matches:lines.filter(row=>pattern.test(row.text)).slice(0,4)
    .map(row=>({...row,text:row.text.length>400?row.text.slice(0,400)+'…':row.text}))}));
}

const mrzValue=char=>char==='<'?0:char.charCodeAt(0)>64?char.charCodeAt(0)-55:Number(char);
const check=(value,digit)=>/^\d$/.test(digit) && String(Array.from(value).reduce((sum,char,index)=>sum+mrzValue(char)*[7,3,1][index%3],0)%10)===digit;
const normalize=name=>name.normalize('NFKD').replace(/\p{M}/gu,'').toUpperCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function mrzFields(text,kind) {
  const rows=text.split(/\r?\n/).map(line=>line.replace(/\s/g,'').toUpperCase());
  const candidates=[];
  for(let i=0;i<rows.length-1;i++) {
    const first=rows[i],second=rows[i+1];
    const passport=kind==='passport', length=first.length;
    if(!first.startsWith(passport?'P':'V') || !(passport?[44]:[36,44]).includes(length) || second.length!==length
      || !/^[A-Z0-9<]+$/.test(first+second) || !/^[A-Z<]{5}/.test(first))continue;
    const names=first.slice(5).split(/<<+/), [surname,given]=names;
    if(!surname || !given || /\d/.test(surname+given) || names.slice(2).some(Boolean))continue;
    const numberOk=check(second.slice(0,9),second[9]), birthOk=/^\d{6}$/.test(second.slice(13,19)) && check(second.slice(13,19),second[19]);
    const expiryOk=/^\d{6}$/.test(second.slice(21,27)) && check(second.slice(21,27),second[27]);
    const composite=second.slice(0,10)+second.slice(13,20)+second.slice(21,43);
    candidates.push({name:(given+' '+surname).replace(/<+/g,' '),rawExpiry:second.slice(21,27),
      digitsValid:numberOk && birthOk && expiryOk && (!passport || check(composite,second[43]))});
  }
  return candidates.length===1?candidates[0]:null;
}
function labelledFields(text) {
  const lines=text.split(/\r?\n/);
  const read=pattern=>{
    const candidates=new Set(lines.map(line=>pattern.exec(line.trim())?.[1]?.trim()).filter(Boolean));
    return candidates.size===1?[...candidates][0]:'';
  };
  return {name:read(/^(?:full name|travell?er(?: name)?|passenger(?: name)?|name)\s*[:=]\s*(.{1,120})$/i),
    expiry:read(/^(?:expiry date|expiration date|expires|valid until|valid to)\s*[:=]\s*(\d{4}-\d\d-\d\d)$/i)};
}
export function documentChecks({text,kind,ticketName,travelDate,today=new Date().toISOString().slice(0,10),ocrScore=null}) {
  if(!['passport','visa','booking'].includes(kind))return ['Choose a document type.'];
  const input=text.slice(0,24000);
  const mrz=kind!=='booking'?mrzFields(input,kind):null;
  const fields=kind==='passport'?{}:labelledFields(input);
  const name=mrz?.name || fields.name;
  const nameMatches=name && normalize(ticketName) && normalize(name)===normalize(ticketName);
  const rawExpiry=mrz?.rawExpiry;
  // MRZ contains a two-digit year. Modern documents use the 2000s; require staff to verify the printed date.
  const parsed=rawExpiry?`20${rawExpiry.slice(0,2)}-${rawExpiry.slice(2,4)}-${rawExpiry.slice(4,6)}`:fields.expiry;
  const expiry=(!mrz || mrz.digitsValid) && parsed && cleanDate(parsed)?parsed:null;
  const checks=[];
  if(kind==='passport' || mrz)checks.push(!mrz?'No readable passport MRZ found. Compare with the original.':
    mrz.digitsValid?'MRZ checksums match. Confirm the printed name and date.':'MRZ checksums fail. Read the original before proceeding.');
  if(ocrScore!==null && ocrScore<85)checks.push('OCR confidence is low. Check every field against the original.');
  checks.push(!name || !normalize(ticketName)?'Name could not be compared. Check the ticket and document manually.':
    nameMatches?'Name matches after removing spacing, punctuation and accents.':'Name differs from the ticket. Send for human review.');
  if(!expiry)checks.push(kind==='booking'?'No labeled booking expiry found. Confirm any deadline separately.':'Expiry could not be verified from the text. Check the original.');
  else if(expiry<today)checks.push(`Expired on ${expiry}. Send for human review.`);
  else if(cleanDate(travelDate) && expiry<=travelDate)checks.push(`Expires on or before the trip date (${expiry}). Send for human review.`);
  else if(Date.parse(expiry)-Date.parse(cleanDate(travelDate)?travelDate:today)<=180*86400000)checks.push(`Expiry is within 180 days (${expiry}). Check the applicable validity rule.`);
  else checks.push(`Extracted expiry: ${expiry}. Confirm against the original and current rules.`);
  return checks;
}

export const sourceCurrent=(source,now=Date.now())=>source && source.freshUntil>now;
// Keep the offer selected for review aligned with the server's confidence and freshness gates.
export const preferredOfferIndex=(offers,threshold,now=Date.now())=>
  offers?.findIndex(offer=>offer.confidence>=threshold && sourceCurrent(offer,now)) ?? -1;
const when=time=>new Date(time).toISOString();
export function briefText({title,caseItems,highlights=[],now=Date.now()}) {
  const lines=[title,'Staff briefing draft',`Prepared ${when(now)}`,''];
  for(const item of caseItems) {
    const {criteria,type,id}=item;
    if(type==='rules' && item.state==='reference' && sourceCurrent(item.rule,now)) {
      lines.push(`${criteria.topic} · ${criteria.destination} · ${criteria.start}`,item.rule.summary,
        `Source: ${item.rule.citation} (checked ${when(item.rule.observedAt)})`,'');
    } else if(['quote','disruption'].includes(type) && item.state==='approved' && sourceCurrent(item.offers?.[item.selected],now)
        && (type!=='disruption' || sourceCurrent(item.flightStatus,now))) {
      const offer=item.offers[item.selected];
      lines.push(`${type} · ${criteria.destination} · ${criteria.start}${item.party?' · '+item.party+' affected travelers':''}`,
        `${offer.currency} ${offer.amount} via ${offer.supplier} (valid until ${when(offer.freshUntil)})`,
        `Source: ${offer.citation} (checked ${when(offer.observedAt)})`);
      if(item.flightStatus)lines.push(`Flight ${criteria.flight}: ${item.flightStatus.state} · ${item.flightStatus.citation} (checked ${when(item.flightStatus.observedAt)})`);
      lines.push('');
    } else lines.push(`${type} case ${id}: pending review, escalated, or evidence expired. Verify manually.`,'');
  }
  if(!caseItems.length)lines.push('No live sources selected. Check current rules, closures and fares before distribution.','');
  if(highlights.length)lines.push('Supplier contract excerpts · confirm in the original',...highlights.flatMap(row=>[
    row.topic,...(row.matches.length?row.matches.map(match=>`Line ${match.line}: ${match.text}`):['No matching line found. Review the full contract.']),'',
  ]));
  return lines.join('\n');
}
