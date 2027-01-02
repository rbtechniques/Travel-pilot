import { briefText, contractHighlights, documentChecks, extractQuote, preferredOfferIndex, sourceCurrent } from './ops-local.js';

const title={quote:'Quote',disruption:'Disruption',rules:'Current rules',price_change:'Price change',payment:'Payment',refund:'Refund',policy_exception:'Policy exception'};
const errors={
  ops_not_configured:'The pilot workspace is not configured. Ask your pilot administrator.',
  ops_access_denied:'This account and staff code could not open the workspace.',
  sign_in_required:'Sign in again to access the workspace.',
  invalid_criteria:'Check the codes, dates, amounts and required fields.',
  independent_review_required:'A different staff member with reviewer access must decide this case.',
  confidence_too_low:'This option is below the evidence threshold. Select a stronger option or escalate.',
  evidence_expired:'Source evidence has expired. Run a fresh lookup and open a new review.',
  case_not_pending:'Another staff member already reviewed this case. Refresh the queue.',
  monitor_exists:'This flight and date are already being monitored. Remove the existing monitor to change the affected traveler count.',
  status_not_configured:'The flight status source is unavailable. Check with the airline and escalate manually.',
  rate_limited:'The pilot is busy. Wait a minute and try again.',
  pilot_capacity_reached:'The pilot workspace has reached its capacity. Contact your administrator.',
  invalid_measurement:'Enter a valid duration and an outcome that applies to this case.',
};
const button=(label,command,attrs='')=>`<button class="button button-outline" type="button" data-ops-command="${command}" ${attrs}>${label}</button>`;
const submit=label=>`<button class="button button-outline" type="submit">${label}</button>`;
const field=(label,name,attrs='')=>`<label>${label}<input name="${name}" ${attrs}></label>`;
const select=(label,name,options)=>`<label>${label}<select name="${name}">${options.map(([value,text,attributes=''])=>`<option value="${value}" ${attributes}>${text}</option>`).join('')}</select></label>`;
const check=(label,name,attrs='')=>`<label class="ops-check"><input type="checkbox" name="${name}" ${attrs}>${label}</label>`;
const options=values=>values.map(value=>[value,value]);
const date='type="date" required';
const code='pattern="[A-Za-z]{3}" maxlength="3" required';
const country='pattern="[A-Za-z]{2}" maxlength="2" required';
const people=field('Travelers','party','type="number" min="1" max="99" required');
const currency=field('Currency','currency',code+' value="USD"');
const amount='type="number" min="0" max="99999999.999" step="0.001"';
const seconds='type="number" min="0" max="604800" step="1"';
const stateLabel={pending:'Awaiting review',approved:'Approved',rejected:'Rejected',escalated:'Needs manual review',reference:'Source checked'};
const textQuery=criteria=>[criteria.flight,criteria.origin,criteria.destination,criteria.start].filter(Boolean).join(' · ');
const ocrRoot=new URL('./ops-ocr-assets/',import.meta.url);
let ocrInUse=false;

async function recognize(file) {
  if(ocrInUse)throw Error('OCR already running');
  ocrInUse=true;
  let worker;
  let rejectWorker;
  let abandoned=false;
  const failure=new Promise((_,reject)=>{rejectWorker=reject;});
  const timeout=setTimeout(()=>rejectWorker(Error('OCR timed out')),45000);
  try {
    const {default:{createWorker}}=await Promise.race([import(new URL('tesseract.esm.min.js',ocrRoot).href),failure]);
    const startup=createWorker('eng',1,{
      workerPath:new URL('worker.min.js',ocrRoot).href,corePath:ocrRoot.href.slice(0,-1),langPath:ocrRoot.href.slice(0,-1),
      cacheMethod:'none',workerBlobURL:false,errorHandler:rejectWorker,
    }).then(instance=>{
      if(abandoned)void instance.terminate().catch(()=>{});
      else worker=instance;
      return instance;
    });
    const instance=await Promise.race([startup,failure]);
    const {data}=await Promise.race([instance.recognize(file),failure]);
    return data;
  } finally {
    clearTimeout(timeout);
    abandoned=true;
    try {if(worker)await worker.terminate();} finally {ocrInUse=false;}
  }
}

export function createOpsPanel({apiUrl,escape}) {
  let active, account, tripKey, trip;
  const when=timestamp=>new Date(timestamp).toLocaleString();
  const printOffer=offer=>`${offer.currency} ${offer.amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:3})} · ${offer.supplier}`;
  const rawCite=(data,label='Source')=>{
    let url;
    try {url=new URL(data.citation);} catch {return '';}
    return url.protocol==='https:'?`<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a> · Checked ${escape(when(data.observedAt))} · Fresh until ${escape(when(data.freshUntil))}`:'';
  };
  const affected=count=>`${count} affected traveler${count===1?'':'s'}`;
  function report(panel,message) {panel.el.querySelector('[data-ops-feedback]').textContent=message;}
  async function api(panel,action='',body) {
    const result=await fetch(apiUrl('/api/ops'+(action?'/'+action:'')),{
      credentials:'same-origin',cache:'no-store',method:body?'POST':'GET',
      headers:{'X-TravelPilot-Ops-Code':panel.code,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),
    });
    const data=await result.json();
    if(!result.ok) {
      if([401,403].includes(result.status) && ['sign_in_required','ops_access_denied'].includes(data.error) && active===panel)lock(panel);
      throw Error(errors[data.error] || 'The request could not be confirmed. Refresh the queue before trying again.');
    }
    return data;
  }
  function lock(panel) {
    panel.code='';
    panel.data=null;
    panel.el.querySelector('[data-ops-remote]').hidden=true;
    panel.el.querySelector('[data-ops-login]')?.reset();
    panel.el.querySelector('[data-ops-queue]').replaceChildren();
    panel.el.querySelector('[data-ops-status]').replaceChildren();
    panel.el.querySelector('[data-ops-brief-cases]').replaceChildren();
    panel.el.querySelectorAll('[data-ops-remote] form').forEach(form=>{form.reset();conditional(form);});
    const preview=panel.el.querySelector('[data-ops-brief]');
    preview.value='';
    preview.hidden=true;
    showTask(panel);
  }
  function draftText(item,offer) {
    const status=item.flightStatus;
    const issue=status.state==='delayed'?`delayed by about ${status.delayMinutes} minutes`:'cancelled';
    return `Hello, flight ${item.criteria.flight} from ${item.criteria.origin} to ${item.criteria.destination} on ${item.criteria.start} is ${issue}. `
      + (offer?`We found an option on ${offer.flights.join(' / ')} departing at ${new Date(offer.departure).toISOString()} for ${offer.currency} ${offer.amount} total for ${item.party}. This price and availability can change. Please let us know if you would like us to confirm it with the supplier.`:
        'We are checking options and will follow up after confirming availability.')
      + ' No changes have been made to your booking.';
  }
  function draftForReview(item,index,threshold) {
    const offer=item.offers?.[index], now=Date.now();
    if(!sourceCurrent(item.flightStatus,now) || !sourceCurrent(offer,now) || offer.confidence<threshold)
      return 'Choose a current option that meets the review threshold to see its message.';
    return draftText(item,offer);
  }
  function queue(panel,data) {
    const current=Date.now();
    const checkboxList=panel.el.querySelector('[data-ops-brief-cases]');
    const selected=new Set([...checkboxList.querySelectorAll(':checked')].map(input=>input.value));
    panel.el.querySelector('[data-ops-status]').textContent=`Signed in as ${data.role}. ${data.capabilities.length?'Connected sources: '+data.capabilities.join(', '):'No sources connected. Ask your administrator to set them up.'}`;
    panel.el.querySelector('[data-ops-queue]').innerHTML=`
      <details><summary>Watched flights (${data.monitors.length})</summary>${data.monitors.length?`<ul class="ops-list">${data.monitors.map(row=>`<li><strong>${escape(textQuery(row.criteria))}</strong>
        <p>Monitor <code>${escape(row.id)}</code></p><p>${escape(affected(row.party))} · ${escape(row.ended?'Travel date ended':row.lastState?.replaceAll('_',' ') || 'Waiting for first check')}${row.ended?'':` · Next check after ${escape(when(row.nextAt))}`}</p>
        ${button('Remove monitor','unmonitor',`data-case="${escape(row.id)}"`)}</li>`).join('')}</ul>`:'<p>No flights are being monitored.</p>'}</details>
      <h4>Cases</h4><p>Review the latest cases and their sources here.</p>
      ${data.items.length?`<ul class="ops-list">${data.items.map(item=>{
        const {id,type,state,criteria,offers,rule,flightStatus}=item;
        const canReview=data.role==='reviewer' && !item.own && state==='pending';
        const verifiedOffers=offers?.filter(offer=>offer.confidence>=data.threshold && sourceCurrent(offer,current)) || [];
        const bestIndex=preferredOfferIndex(offers,data.threshold,current);
        const usable=state==='approved' && (!offers || (sourceCurrent(offers[item.selected],current) && (!flightStatus || sourceCurrent(flightStatus,current))));
        const gate=!['quote','disruption','rules'].includes(type);
        const evidenceExpired=Boolean((flightStatus && !sourceCurrent(flightStatus,current)) || (offers?.length && !verifiedOffers.length));
        const context=[criteria.category,criteria.topic,textQuery(criteria),criteria.end?'Through '+criteria.end:''].filter(Boolean).join(' · ') || [
          criteria.reason?.replaceAll('_',' '),
          criteria.previousAmount!=null?`Previous ${criteria.currency} ${criteria.previousAmount}`:'',
          criteria.amount!=null?`${criteria.currency} ${criteria.amount}`:'',
        ].filter(Boolean).join(' · ');
        return `<li><strong>${escape(title[type])} · ${escape(stateLabel[state])}</strong>
          <p>${escape(context)}${item.party?` · ${escape(affected(item.party))}`:criteria.party?` · ${escape(criteria.party)} travelers`:''}</p>
          <details><summary>Case details</summary><p>Case <code>${escape(id)}</code>${item.relatedCase?` · Related case <code>${escape(item.relatedCase)}</code>`:''}${item.monitorId?` · Monitor <code>${escape(item.monitorId)}</code>`:''} · ${escape(when(item.createdAt))}${gate?'':` · Evidence score ${escape(item.confidence)}%`}</p></details>
          <p>${escape(state==='pending' || state==='escalated' || state==='reference'?item.reason:state==='approved'?'Staff approved. Confirm the price and availability before any external action.':'Staff declined this case.')}</p>
          ${rule?`<p>${sourceCurrent(rule,current)?escape(rule.summary):'Source expired. Check with the official authority again.'}</p><p>${rawCite(rule,'Official source')}</p>`:''}
          ${flightStatus?`<p>Flight ${escape(flightStatus.state)}${flightStatus.delayMinutes?` · ${escape(flightStatus.delayMinutes)} minutes`:''} · ${rawCite(flightStatus,'Flight status source')}</p>`:''}
          ${offers?.length?`<ul class="ops-offers">${offers.map((offer,index)=>`<li>
            ${item.selected===index?'Approved option: ':''}${escape(printOffer(offer))} · ${escape(offer.availability)} · Evidence ${escape(offer.confidence)}%${offer.flights?` · ${escape(offer.flights.join(' / '))} · ${escape(when(offer.departure))}`:''}
            ${item.originalAmount!==null && item.originalAmount!==undefined?` · Original total ${escape(offer.currency+' '+item.originalAmount)}`:''}
            · ${rawCite(offer,'Supplier citation')}${sourceCurrent(offer,current)?'':' · Expired'}
            </li>`).join('')}</ul>`:''}
          ${type==='disruption' && flightStatus && (usable || state==='pending') && !evidenceExpired?`<details><summary>${usable?'Approved traveler draft':'Traveler draft for review'}</summary>
            <p data-ops-draft>${escape(usable?draftText(item,offers[item.selected]):draftForReview(item,bestIndex,data.threshold))}</p></details>`:''}
          ${canReview?`<form class="ops-form" data-ops-form="decide" data-case="${escape(id)}">
            ${offers?.length?select('Option','offer',offers.map((offer,index)=>[index,`${index+1}. ${escape(printOffer(offer))}${offer.confidence<data.threshold?' (below threshold)':!sourceCurrent(offer,current)?' (expired)':''}`,index===bestIndex?'selected':''])):''}
            ${select('Decision','decision',[['approved','Approve'],['rejected','Reject'],['escalated','Escalate for manual review']])}
            ${check('I checked the sources or the external booking and authorize the draft or handoff.','verified')}
            ${submit('Record decision')}${evidenceExpired?'<p>Evidence expired. A fresh lookup is required to approve.</p>':''}</form>`:''}
          ${state!=='pending' && !item.outcome?`<details><summary>Record pilot outcome</summary><form class="ops-form" data-ops-form="outcome" data-case="${escape(id)}">
            ${field('Staff handle time, seconds','handleSeconds',seconds+' required')}
            ${type==='quote' && item.selected!=null?field(`Confirmed supplier total (${escape(offers[item.selected].currency)})`,'actualAmount',amount):''}
            ${check('Quality review found an unsupported claim','unsupported')}${check('Needed human escalation','escalated')}
            ${type==='disruption' && flightStatus?check('External rebooking is complete','rebooked'):''}
            ${submit('Save outcome')}</form></details>`:''}
        </li>`;
      }).join('')}</ul>`:'<p>No pilot cases yet.</p>'}
      <details><summary>Measurements · last 90 days</summary>
      <div class="ops-table"><table><thead><tr><th scope="col">Measure</th><th scope="col">Baseline</th><th scope="col">Pilot</th></tr></thead>
      <tbody>${[['handleSeconds','Average handle time',false],['quoteAccuracy','Exact quote match',true],['rebookingSeconds','Average time to rebook',false],
      ['unsupportedRate','Unsupported claim rate',true],['escalationRate','Escalation rate',true]].map(([key,label,percent])=>`<tr><th scope="row">${label}</th>${['baseline','pilot'].map(group=>{
        const {count,value}=data.metrics[group][key];return `<td>${count?`${percent?Math.round(value*1000)/10+'%':value+' s'} (n=${count})`:'No samples'}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>
      </details><details><summary>Source and review log</summary><p>Recent events only. No document text, credentials or request bodies are shown.</p>
      <ul class="ops-list">${data.audit.map(row=>`<li>${escape(when(row.at))} · ${escape(row.event.replaceAll('_',' '))}
        ${row.kind?` · ${escape(row.kind)}`:''}${row.result?` · ${escape(row.result.replaceAll('_',' '))}`:''}
        ${row.id?` · <code>${escape(row.id)}</code>`:''}</li>`).join('')}</ul></details>`;
    checkboxList.innerHTML=data.items.filter(item=>['quote','disruption','rules'].includes(item.type)).map(item=>check(
      `${escape(title[item.type])} · ${escape(textQuery(item.criteria))} · ${escape(stateLabel[item.state])}`,'case',
      `value="${escape(item.id)}" ${selected.has(item.id)?'checked':''}`)).join('');
  }
  async function load(panel) {
    const data=await api(panel);
    if(active!==panel || !panel.code)return;
    panel.data=data;
    queue(panel,data);
    showTask(panel);
  }
  function conditional(form) {
    const category=form.elements.category?.value;
    const type=form.elements.type?.value;
    const topic=form.elements.topic?.value;
    const fields=category?{
      origin:['flight','transfer'].includes(category),end:['flight','hotel'].includes(category),nationality:category==='visa',pickupTime:category==='transfer',
    }:type && form.dataset.opsForm==='gate'?{currency:type!=='policy_exception',amount:type!=='policy_exception',previousAmount:type==='price_change'}:
      topic?{nationality:topic==='entry'}:{};
    for(const [name,enabled] of Object.entries(fields)) {
      const input=form.elements[name];
      input.disabled=!enabled;
      input.closest('label').hidden=!enabled;
    }
    if(category) {
      form.elements.end.required=category==='hotel';
      form.elements.destination.pattern=category==='visa'?'[A-Za-z]{2}':'[A-Za-z]{3}';
      form.elements.destination.maxLength=category==='visa'?2:3;
    }
  }
  function createNode(panel) {
    const el=document.createElement('div');
    el.className='ops-panel';
    el.innerHTML=`
      <p data-ops-feedback role="status"></p>
      <label class="ops-task-picker">What would you like to do?
        <select data-ops-task-picker>
          <optgroup label="Team workspace">
            <option value="queue">Review cases</option>
            <option value="disruption">Check or watch a flight</option>
            <option value="quote">Create a quote</option>
            <option value="rules">Check travel rules</option>
            <option value="gate">Request an approval</option>
            <option value="baseline">Record a baseline</option>
          </optgroup>
          <optgroup label="On this device">
            <option value="document">Check a document</option>
            <option value="brief">Create a briefing</option>
          </optgroup>
        </select>
      </label>
      ${account?`<form class="ops-form" data-ops-form="login" data-ops-login>
        ${field('Staff access code','code','type="password" minlength="32" maxlength="256" required autocomplete="off"')}
        ${submit('Open team workspace')}</form>`:'<p data-ops-signin>Sign in to use the team workspace, or choose a tool under On this device.</p>'}
      <div data-ops-remote hidden>
        <p data-ops-status></p>
        ${button('Refresh queue','refresh')} ${button('Lock workspace','lock')}
        <section data-ops-task="disruption" hidden><h3>Check or watch a flight</h3><p>Use the airline flight number and departure date. Enter the number of travelers on the affected booking. The monitor checks the trusted source about every 15 minutes.</p>
          <form class="ops-form" data-ops-form="disruption">
            ${field('Flight number','flight','maxlength="7" required')}${field('From airport','origin',code)}${field('To airport','destination',code)}
            ${field('Departure date','start',date)}${people}${currency}${field('Original total (optional)','originalAmount',amount)}
            <div>${submit('Check status and alternatives')} <button type="submit" class="button button-outline" value="monitor">Monitor flight</button></div>
          </form></section>
        <section data-ops-task="quote" hidden><h3>Create a quote</h3>
          <p>Paste the email to extract search fields on this device. Confirm the fields before searching approved suppliers.</p>
          <form class="ops-form" data-ops-form="quote">
            <label class="ops-wide">Request email<textarea name="email" maxlength="8000" rows="4" placeholder="Subject: Flight BOS to LHR 2027-05-10 for 4 in USD"></textarea></label>
            <div class="ops-wide">${button('Extract criteria','extract')} <span data-ops-extract role="status"></span></div>
            ${select('Service','category',options(['flight','hotel','transfer','activity','visa']))}
            ${field('Origin airport or location code','origin',code)}${field('Destination code (2 letters for visa; 3 otherwise)','destination',code)}
            ${field('Arrival or departure date','start',date)}${field('Return or checkout date','end','type="date"')}
            ${people}${currency}${field('Passport country code','nationality',country)}
            ${field('Local pickup time','pickupTime','type="time" required')}${submit('Search approved inventory')}
          </form></section>
        <section data-ops-task="rules" hidden><h3>Check travel rules</h3><form class="ops-form" data-ops-form="rules">
          ${select('Topic','topic',[['entry','Entry requirements'],['closures','Closures']])}
          ${field('Destination country code','destination',country)}${field('Passport country code','nationality',country)}
          ${field('Travel date','start',date)}${submit('Check current source')}</form></section>
        <section data-ops-task="gate" hidden><h3>Request an approval</h3><p>Use the case ID to track the decision in your booking or finance system.</p>
          <form class="ops-form" data-ops-form="gate">
            ${select('Request','type',Object.entries(title).slice(3))}
            ${select('Reason','reason',[['supplier_update','Supplier update'],['customer_request','Customer request'],['policy_review','Policy review'],['other','Other']])}
            ${field('Related pilot case ID (optional)','relatedCase','maxlength="36"')}
            ${currency}${field('Amount','amount',amount+' required')}${field('Previous amount','previousAmount',amount+' required')}
            ${submit('Request independent review')}
          </form></section>
        <section data-ops-task="baseline" hidden><h3>Record a baseline</h3><form class="ops-form" data-ops-form="baseline">
          ${field('Staff handle time, seconds','handleSeconds',seconds+' required')}${field('Time to rebook, seconds (if applicable)','rebookingSeconds',seconds)}
          ${select('Quote matched final price','accurate',[['','Not applicable'],['true','Yes'],['false','No']])}
          ${check('Quality review found an unsupported claim','unsupported')}${check('Needed human escalation','escalated')}
          ${submit('Save baseline')}</form></section>
        <section data-ops-task="queue"><h3>Team cases</h3><div data-ops-queue></div></section>
      </div>
      <section data-ops-task="document" hidden><h3>Check a document</h3>
        <p>English image OCR runs on this device. Compare the results with the original document and current travel rules.</p>
        <form class="ops-form" data-ops-form="document" autocomplete="off">
          ${select('Document type','kind',[['passport','Passport'],['visa','Visa'],['booking','Booking form']])}
          ${field('Name printed on ticket','ticketName','maxlength="120" required')}
          ${field('Travel date','travelDate',date)}
          ${field('Image (PNG, JPEG or WebP, up to 10 MB)','image','type="file" accept="image/png,image/jpeg,image/webp"')}
          <label class="ops-wide">Or paste document text<textarea name="text" maxlength="24000" rows="4"></textarea></label>
          <div class="ops-wide">${submit('Check document')} ${button('Clear document','clear-document')}</div>
          <ul class="ops-wide" data-ops-document role="status"></ul>
        </form>
      </section>
      <section data-ops-task="brief" hidden><h3>Create a briefing</h3>
        <p>Extract relevant contract lines and assemble a staff draft from selected cases. Review before sharing.</p>
        <form class="ops-form" data-ops-form="brief" autocomplete="off">
          ${field('Briefing title','title','maxlength="120" required value="Group travel briefing"')}
          <label class="ops-wide">Supplier contract text<textarea name="contract" maxlength="24000" rows="5"></textarea></label>
          <div class="ops-wide" data-ops-brief-cases></div>
          ${check('Include current trip dates and schedule','itinerary','checked')}
          <div class="ops-wide">${submit('Build draft')} ${button('Download draft','download')} ${button('Clear draft','clear-brief')}</div>
          <textarea class="ops-wide" data-ops-brief rows="8" aria-label="Briefing preview" readonly hidden></textarea>
        </form>
      </section>`;
    return el;
  }
  function showTask(panel) {
    const task=panel.el.querySelector('[data-ops-task-picker]').value;
    const local=['document','brief'].includes(task);
    const login=panel.el.querySelector('[data-ops-login]');
    const signedIn=Boolean(panel.code && panel.data);
    if(login)login.hidden=local || signedIn;
    const signIn=panel.el.querySelector('[data-ops-signin]');
    if(signIn)signIn.hidden=local;
    panel.el.querySelector('[data-ops-remote]').hidden=local || !signedIn;
    panel.el.querySelectorAll('[data-ops-task]').forEach(section=>{section.hidden=section.dataset.opsTask!==task;});
  }
  function generateBrief(panel,form) {
    const data=new FormData(form);
    const selected=new Set(data.getAll('case'));
    const contract=data.get('contract').trim();
    let preview=briefText({title:data.get('title').trim(),caseItems:(panel.data?.items || []).filter(item=>selected.has(item.id)),
      highlights:contract?contractHighlights(contract):[]});
    if(data.has('itinerary') && trip)preview+=`\nTrip: ${trip.destination} · ${trip.start} to ${trip.end} · ${trip.travelers} travelers\n`
      + [...trip.activities].sort((a,b)=>a.day-b.day || a.time.localeCompare(b.time)).map(item=>`Day ${item.day+1} ${item.time} — ${item.name}`).join('\n');
    return preview;
  }
  function wire(panel) {
    const {el}=panel;
    el.querySelectorAll('[data-ops-form]').forEach(conditional);
    showTask(panel);
    el.addEventListener('change',event=>{
      if(event.target.matches('[data-ops-task-picker]')) {showTask(panel);return;}
      const form=event.target.form;
      if(form?.dataset.opsForm==='decide' && event.target.name==='offer') {
        const item=panel.data?.items.find(row=>row.id===form.dataset.case);
        const draft=form.closest('li')?.querySelector('[data-ops-draft]');
        if(item && draft)draft.textContent=draftForReview(item,Number(event.target.value),panel.data.threshold);
      }
      if(form?.dataset.opsForm)conditional(form);
    });
    el.addEventListener('click',async event=>{
      const target=event.target.closest('[data-ops-command]');
      if(!target)return;
      const form=target.form;
      const cmd=target.dataset.opsCommand;
      if(cmd==='lock') {lock(panel);return report(panel,'Team workspace locked.');}
      if(cmd==='extract') {
        const {values,conflicts}=extractQuote(form.elements.email.value);
        for(const name of new Set([...Object.keys(values),...conflicts]))form.elements[name].value=values[name] ?? '';
        conditional(form);
        form.querySelector('[data-ops-extract]').textContent=conflicts.length?`Confirm conflicting fields: ${conflicts.join(', ')}.`:
          Object.keys(values).length?'Review extracted criteria and fill in missing fields.':'No recognized criteria. Enter the search fields manually.';
        return;
      }
      if(cmd==='clear-document' || cmd==='clear-brief') {
        if(cmd==='clear-document')panel.documentRun++;
        form.reset();
        if(cmd==='clear-document')form.querySelector('[data-ops-document]').replaceChildren();
        else {const preview=form.querySelector('[data-ops-brief]');preview.value='';preview.hidden=true;}
        return;
      }
      if(cmd==='download') {
        if(!form.reportValidity())return;
        const url=URL.createObjectURL(new Blob([generateBrief(panel,form)],{type:'text/plain;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download='travelpilot-briefing-draft.txt';a.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        return;
      }
      if(panel.busy)return;
      panel.busy=true;
      try {
        if(cmd==='unmonitor')await api(panel,cmd,{id:target.dataset.case});
        await load(panel);
        if(active===panel)report(panel,cmd==='unmonitor'?'Flight monitor removed.':'Team queue refreshed.');
      } catch(error) {if(active===panel)report(panel,error.message);}
      finally {panel.busy=false;}
    });
    el.addEventListener('submit',async event=>{
      const form=event.target;
      const mode=form.dataset.opsForm;
      if(!mode)return;
      event.preventDefault();
      event.stopPropagation();
      const data=new FormData(form), body=Object.fromEntries(data);
      if(mode==='document') {
        const result=form.querySelector('[data-ops-document]');
        const run=++panel.documentRun;
        const file=data.get('image');
        let text=data.get('text'), ocrScore=null;
        try {
          if(!file?.size && !text.trim())throw Error('No input');
          if(file?.size) {
            if(file.size>10*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('File format');
            result.textContent='Reading the image on this device…';
            const recognized=await recognize(file);
            text=recognized.text;ocrScore=recognized.confidence;
          }
          if(active!==panel || run!==panel.documentRun)return;
          const checks=documentChecks({text,ocrScore,kind:body.kind,ticketName:body.ticketName,travelDate:body.travelDate});
          form.elements.image.value='';
          form.elements.ticketName.value='';
          form.elements.text.value='';
          result.replaceChildren(...checks.map(line=>{const row=document.createElement('li');row.textContent=line;return row;}));
        } catch {if(active===panel && run===panel.documentRun)result.textContent='Could not read the image. Try a smaller image or paste the document text for a local check.';}
        return;
      }
      if(mode==='brief') {
        const preview=form.querySelector('[data-ops-brief]');
        preview.value=generateBrief(panel,form);preview.hidden=false;
        return;
      }
      if(panel.busy)return;
      panel.busy=true;
      try {
        if(mode==='login') {
          panel.code=body.code;
          form.reset();
          await load(panel);
          if(active===panel && panel.code)report(panel,'Team workspace opened.');
          return;
        }
        delete body.email;
        for(const name of ['destination','origin','nationality','currency','flight'])if(body[name])body[name]=body[name].trim().toUpperCase();
        for(const name of ['party','originalAmount','amount','previousAmount','offer','handleSeconds','rebookingSeconds','actualAmount'])
          if(name in body)body[name]=body[name]===''?null:Number(body[name]);
        if(['outcome','baseline','decide'].includes(mode))for(const name of ['unsupported','escalated','rebooked','verified'])body[name]=data.has(name);
        if(mode==='baseline')body.accurate=body.accurate===''?null:body.accurate==='true';
        if(form.dataset.case)body.id=form.dataset.case;
        const action=mode==='disruption' && event.submitter?.value==='monitor'?'monitor':mode;
        const result=await api(panel,action,body);
        if(active!==panel || !panel.code)return;
        if(mode==='quote')form.elements.email.value='';
        report(panel,result.flightStatus?`Flight ${result.flightStatus.state.replaceAll('_',' ')} · checked ${when(result.flightStatus.observedAt)}.`:
          action==='monitor'?'Monitor saved. The first check runs shortly.':result.item?`Case ${result.item.id}: ${stateLabel[result.item.state]}.`:'Measurement saved.');
        const status=el.querySelector('[data-ops-feedback]');
        if(result.flightStatus) {
          const cite=document.createElement('span');
          cite.innerHTML=' '+rawCite(result.flightStatus,'Flight status source');
          status.append(cite);
        }
        await load(panel);
        if(active===panel && (result.item || action==='monitor')) {
          el.querySelector('[data-ops-task-picker]').value='queue';
          showTask(panel);
        }
      } catch(error) {if(active===panel)report(panel,error.message);}
      finally {panel.busy=false;}
    });
  }
  return {mount(host,email,nextTrip,key) {
    if(!host)return;
    trip=nextTrip;
    if(!active || account!==email || tripKey!==key) {
      account=email;tripKey=key;
      const panel={code:'',documentRun:0};
      panel.el=createNode(panel);
      active=panel;
      wire(panel);
    }
    host.append(active.el);
  }};
}
