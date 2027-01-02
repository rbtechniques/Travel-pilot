const categoryNames={flight:'Flights',hotel:'Hotels',transfer:'Transfers',activity:'Activities',visa:'Visa services'};
const summaries={flight:'Economy fares for all adults, including taxes and excluding extras.',hotel:'Total for one room across all nights and guests.',transfer:'Total for one transfer for all passengers.',activity:'Total for all participants.',visa:'Service prices for all applicants. Check entry requirements and government fees with official authorities.'};
const ordinaryErrors={
  sign_in_required:'Your session ended. Sign in again to use live inventory.',
  inventory_not_configured:'Live inventory has not been connected on this site.',
  provider_unavailable:'The provider did not return fresh offers. Try again later.',
  feed_unavailable:'This feed or currency is no longer connected.',
  invalid_search:'Check the route or destination, dates, traveler count, and currency.',
  invalid_target:'Enter a target price and choose a check frequency.',
  rate_limited:'Too many checks are running. Try again in a minute.',
  check_too_soon:'This watch was just checked. Try again in a minute.',
  watch_inactive:'Resume this watch before checking it. Watches stop after their travel date.',
  watch_limit:'You can save up to 20 watches. Remove one to add another.',
  inventory_capacity:'This site has reached its watch limit.',
  watch_exists:'You already have a watch for this search and target.',
  watch_not_found:'This watch was removed. Refresh the list to see current watches.',
  watch_changed:'This watch changed elsewhere. Cancel editing and refresh before trying again.',
};
const statusText={quoted:'Quote received',no_offers:'No current offers',currency_unavailable:'No offers in this currency',provider_unavailable:'Feed temporarily unavailable',feed_unavailable:'Feed disconnected',pending:'Waiting for first check'};
const dateText=value=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
function amountText(amount,currency) {
  const options={style:'currency',currency,currencyDisplay:'code'};
  const decimals=String(amount).split('.')[1]?.length || 0;
  const standard=new Intl.NumberFormat(undefined,options);
  return decimals<=standard.resolvedOptions().maximumFractionDigits?standard.format(amount):
    new Intl.NumberFormat(undefined,{...options,maximumFractionDigits:decimals}).format(amount);
}
const timestamp=(value,escape)=>`<time datetime="${new Date(value).toISOString()}">${escape(dateText(value))}</time>`;
const titleFor=query=>[query.origin,query.destination].filter(Boolean).join(' → ');
const whenFor=query=>query.start+(query.end?' to '+query.end:'')+(query.pickupTime?' at '+query.pickupTime:'');
const supplierLink=(quote,escape)=>quote.url && (!quote.expiresAt || Date.parse(quote.expiresAt)>Date.now())?
  `<p><a href="${escape(quote.url)}" target="_blank" rel="noopener noreferrer">Supplier offer (opens new tab)</a></p>`:'';


export function createInventoryPanel({apiUrl,escape}) {
  let current;
  async function api(action='',input) {
    const response=await fetch(apiUrl('/api/inventory'+(action?'/'+action:'')),input===undefined?{}:{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
    });
    if(!response.ok) {
      const error=(await response.json().catch(()=>null))?.error;
      throw Error(Object.hasOwn(ordinaryErrors,error)?ordinaryErrors[error]:'Live inventory is unavailable. Try again later.');
    }
    return response.json();
  }
  function newPanel(account,trip) {
    const view=document.createElement('div');
    const panel={view,account,destination:trip.destination,start:trip.start,end:trip.end,party:trip.travelers,busy:false,loading:false,configKey:null,logKey:null,editing:null,watches:[]};
    if(!account) {
      view.innerHTML='<p>Sign in to look up live prices, save watches, and get alerts here.</p><button type="button" class="button button-outline" data-action="account">Log in / Sign up</button>';
      return panel;
    }
    view.innerHTML=`<div data-inventory-form></div><div class="inventory-management">
      <div class="inventory-heading"><h3 tabindex="-1" data-inventory-heading>Your price watches</h3><button class="text-button" type="button" data-inventory-command="refresh">Refresh</button></div>
      <p>Watches run while you’re away. We’ll alert you here when a matching price first reaches your target or falls back to it.</p>
      <p data-inventory-message role="status">Loading live inventory…</p>
      <div data-inventory-log></div></div>`;
    view.addEventListener('submit',event=>submit(panel,event));
    view.addEventListener('change',event=>{
      if(event.target.name==='category'){showFields(panel,event.target.value);return;}
      if(event.target.form?.id==='inventory-search' && !['target','interval'].includes(event.target.name))clearResults(panel);
    });
    view.addEventListener('input',event=>{
      if(event.target.form?.id==='inventory-search' && !['target','interval','category'].includes(event.target.name))clearResults(panel);
    });
    view.addEventListener('click',event=>command(panel,event));
    return panel;
  }
  function clearResults(panel) {
    panel.searchSequence=(panel.searchSequence || 0)+1;
    const output=panel.view.querySelector('[data-inventory-results]');
    if(output)output.innerHTML='';
    const message=panel.view.querySelector('[data-inventory-result-message]');
    if(message && !panel.busy)message.textContent='';
  }
  function showFields(panel,category) {
    clearResults(panel);
    const fields=panel.view.querySelector('[data-inventory-fields]');
    const date=new Date().toISOString().slice(0,10);
    const start=panel.start>=date?panel.start:'';
    const end=panel.end>panel.start && panel.end>date?panel.end:'';
    const code=(name,label,length,placeholder)=>`<label>${label}<input name="${name}" required pattern="[A-Za-z]{${length}}" maxlength="${length}" placeholder="${placeholder}" autocapitalize="characters"></label>`;
    const field=(name,label,placeholder,value='')=>`<label>${label}<input name="${name}" required maxlength="100" placeholder="${placeholder}" value="${escape(value)}"></label>`;
    const place=escape(panel.destination);
    const currency=panel.feeds[category]?.currency;
    const isFlight=category==='flight', isVisa=category==='visa', isTransfer=category==='transfer', isHotel=category==='hotel';
    fields.innerHTML=`
      ${isFlight?code('origin','Departure airport code',3,'JFK'):isVisa?code('nationality','Passport country code',2,'US'):isTransfer?field('origin','Pickup location','Airport or address'):''}
      ${isFlight?code('destination','Arrival airport code',3,'LIS'):isVisa?code('destination','Destination country code',2,'PT'):field('destination',isTransfer?'Dropoff location':'Destination',isTransfer?'Hotel or address':'City or area',panel.destination)}
      ${category==='activity'?'<label>Activity or keyword <small>optional</small><input name="detail" maxlength="100" placeholder="e.g. walking tour"></label>':''}
      <label>${isFlight?'Departure date':isHotel?'Check-in':isTransfer?'Pickup date':isVisa?'Planned arrival':'Activity date'}<input name="start" type="date" min="${date}" value="${escape(start)}" required></label>
      ${isFlight||isHotel?`<label>${isHotel?'Check-out':'Return date'} ${isFlight?'<small>optional</small>':''}<input name="end" type="date" min="${date}" value="${escape(isHotel?end:'')}" ${isHotel?'required':''}></label>`:''}
      ${isTransfer?'<label>Pickup time <small>local</small><input name="pickupTime" type="time" required></label>':''}
      <label>${isFlight?'Adults':isHotel?'Guests':isTransfer?'Passengers':isVisa?'Applicants':'Participants'}<input name="party" type="number" min="1" max="9" value="${Math.max(1,Math.min(9,Number(panel.party)||1))}" required></label>
      <label>Currency<input name="currency" value="${escape(currency || 'USD')}" pattern="[A-Za-z]{3}" maxlength="3" required ${currency?'readonly':''}></label>`;
    panel.view.querySelector('[data-inventory-price-note]').textContent=summaries[category];
    panel.view.querySelector('[data-inventory-destination]').innerHTML=`Trip context: ${place}. Search any destination.`;
  }
  function showConfig(panel,feeds) {
    const next=JSON.stringify(feeds);
    if(panel.configKey===next)return;
    panel.configKey=next;
    panel.feeds=feeds;
    const element=panel.view.querySelector('[data-inventory-form]');
    const available=Object.keys(categoryNames).filter(category=>Object.hasOwn(feeds,category));
    if(!available.length) {
      element.innerHTML='<p>No live suppliers are connected yet. When your site connects a supplier, you can search its prices and save a watch here.</p>';
      return;
    }
    element.innerHTML=`<form class="inventory-form" id="inventory-search">
      <label>What are you looking for?<select name="category">${available.map(category=>`<option value="${category}">${categoryNames[category]} · ${escape(feeds[category].source)}</option>`).join('')}</select></label>
      <p data-inventory-destination></p>
      <div class="inventory-fields" data-inventory-fields></div>
      <p data-inventory-price-note></p>
      <button type="submit" class="button button-outline" value="search">Search live prices</button>
      <div class="inventory-target"><div><h3 data-inventory-editor-title>Watch this search</h3><p>Set a target for the total price in the selected currency.</p></div>
        <label>Target price<input name="target" type="number" min="0" max="99999999.999" step="0.001" placeholder="e.g. 450"></label>
        <label>Check every<select name="interval"><option value="1">Hour</option><option selected value="6">6 hours</option><option value="24">Day</option></select></label>
        <div class="inventory-editor-actions"><button type="submit" class="button button-primary" value="create" data-inventory-save>Save watch</button> <button type="button" class="text-button" data-inventory-command="cancel-edit" hidden>Cancel editing</button></div>
      </div>
      <p data-inventory-result-message role="status"></p><div data-inventory-results></div>
    </form>`;
    showFields(panel,available[0]);
  }
  function renderSearch(panel,report) {
    const results=panel.view.querySelector('[data-inventory-results]');
    const message=panel.view.querySelector('[data-inventory-result-message]');
    message.textContent=report.offers.length?`${report.offers.length} current offer${report.offers.length===1?'':'s'}`:statusText[report.status];
    results.innerHTML=`<p>${escape(report.source)} · Checked ${timestamp(report.observedAt,escape)}</p>
      ${report.offers.length?`<ul class="inventory-list">${report.offers.map(offer=>`<li>
        <div><strong>${escape(offer.title)}</strong>${offer.detail?`<p>${escape(offer.detail)}</p>`:''}
        ${offer.expiresAt?`<p>Offer expires ${timestamp(offer.expiresAt,escape)}</p>`:''}</div>
        <div><strong>${escape(amountText(offer.amount,offer.currency))}</strong>${supplierLink(offer,escape)}</div></li>`).join('')}</ul>
        <p>Prices and availability can change. Confirm with the supplier before booking.</p>`:''}`;
  }
  function renderLog(panel,{watches,alerts}) {
    const expiredLinks=alerts.map(alert=>alert.quote.expiresAt && Date.parse(alert.quote.expiresAt)<=Date.now());
    const key=JSON.stringify([watches,alerts,expiredLinks]);
    if(panel.logKey===key)return;
    panel.logKey=key;
    const box=panel.view.querySelector('[data-inventory-log]');
    const button=(action,id,label)=>`<button type="button" class="text-button" data-inventory-command="${action}" data-inventory-id="${escape(id)}">${label}</button>`;
    const unread=alerts.filter(alert=>!alert.read).length;
    box.innerHTML=`${watches.length?`<ul class="inventory-list">${watches.map(watch=>{
      const {query,quote,id}=watch;
      const state=watch.expired?'Ended':watch.paused?'Paused':statusText[watch.status];
      return `<li><div><strong>${escape(categoryNames[query.category])} · ${escape(titleFor(query))}</strong>
      <p>${escape(whenFor(query))} · ${query.party} traveler${query.party===1?'':'s'}${query.nationality?' · passport '+escape(query.nationality):''}${query.detail?' · '+escape(query.detail):''}</p>
      <p>Target ${escape(amountText(watch.target,query.currency))} · ${escape(state)}${watch.lastAttemptAt!==null?` · Checked ${timestamp(watch.lastAttemptAt,escape)}`:''}</p>
      ${quote?`<p>Last quote ${escape(amountText(quote.amount,quote.currency))} via ${escape(quote.source)} · ${timestamp(quote.observedAt,escape)}</p>`:''}
      ${!watch.paused && !watch.expired?`<p>Every ${watch.intervalHours} h · ${watch.nextAt>Date.now()?`Next check around ${timestamp(watch.nextAt,escape)}`:'Next check due'}</p>`:''}
      </div><div class="inventory-watch-actions">
        ${button('edit',id,'Edit')}
        ${watch.expired?'':watch.paused?button('resume',id,'Resume'):button('check',id,'Check now')+button('pause',id,'Pause')}
        ${button('remove',id,'Remove')}
      </div></li>`;
    }).join('')}</ul>`:'<p>No saved watches yet.</p>'}
      <div class="inventory-heading inventory-alert-heading"><h3>Price alerts${unread?` <span>(${unread} new)</span>`:''}</h3>${unread?button('read','','Mark all as read'):''}</div>
      ${alerts.length?`<ul class="inventory-list">${alerts.map(alert=>`<li><div><strong>${alert.read?'':'New · '}${escape(titleFor(alert.query))}</strong>
      <p>${escape(categoryNames[alert.query.category])} · ${escape(whenFor(alert.query))} · ${alert.query.party} traveler${alert.query.party===1?'':'s'}</p>
      <p>${escape(alert.quote.title)} · ${escape(alert.quote.source)} · ${timestamp(alert.quote.observedAt,escape)}</p>
      ${alert.quote.expiresAt?`<p>Offer expiry: ${timestamp(alert.quote.expiresAt,escape)}</p>`:''}${supplierLink(alert.quote,escape)}</div>
      <div><strong>${escape(amountText(alert.quote.amount,alert.quote.currency))}</strong>
      <p>Target ${escape(amountText(alert.target,alert.query.currency))}</p></div></li>`).join('')}</ul>`:'<p>Price alerts will appear here when an offer meets a target.</p>'}`;
  }
  async function refresh(panel,{quiet=false,notice=''}={}) {
    if(panel.loading) {
      if(quiet)return;
      await panel.loading.catch(()=>{});
      if(current!==panel)return;
    }
    const reading=api();
    panel.loading=reading;
    const status=panel.view.querySelector('[data-inventory-message]');
    try {
      const report=await reading;
      if(current!==panel || (quiet && (panel.busy || panel.view.querySelector('[data-inventory-log]').contains(document.activeElement))))return;
      if(!panel.editing)showConfig(panel,report.feeds);
      panel.watches=report.watches;
      renderLog(panel,report);
      status.textContent=notice || (quiet && status.textContent.startsWith('Loading')?'':quiet?status.textContent:'');
    } catch(error) {
      if(current===panel && (!quiet || panel.configKey===null))status.textContent=error.message;
    } finally {if(panel.loading===reading)panel.loading=null;}
  }
  async function submit(panel,event) {
    if(event.target.id!=='inventory-search')return;
    event.preventDefault();
    if(panel.busy)return;
    const form=event.target,data=new FormData(form), action=event.submitter?.value==='create'?(panel.editing?'update':'create'):'search';
    const category=data.get('category'), query={category,party:Number(data.get('party'))};
    for(const key of ['origin','destination','nationality','start','end','detail','pickupTime','currency']) {
      const value=data.get(key)?.trim();
      if(value)query[key]=(key==='currency' || key==='nationality' || ((key==='origin' || key==='destination') && (category==='flight' || category==='visa')))?value.toUpperCase():value;
    }
    const message=panel.view.querySelector('[data-inventory-result-message]');
    if(action!=='search' && !data.get('target')) {
      message.textContent='Enter a target price for this watch.';
      form.elements.namedItem('target').focus();return;
    }
    const input=action==='search'?{query}:{query,target:Number(data.get('target')),intervalHours:Number(data.get('interval')),...(action==='update'?panel.editing:{})};
    const sequence=panel.searchSequence;
    panel.busy=true;
    if(action==='search')panel.view.querySelector('[data-inventory-results]').innerHTML='';
    message.textContent=action==='search'?'Checking the live feed…':'Saving your watch…';
    for(const control of form.querySelectorAll('button'))control.disabled=true;
    try {
      const output=await api(action,input);
      if(current!==panel)return;
      if(action!=='search') {
        if(action==='update')finishEdit(panel);
        message.textContent=action==='create'?'Watch saved. The first check is due now.':'Watch updated. Its schedule has been refreshed.';
        await refresh(panel);
      } else if(sequence===panel.searchSequence)renderSearch(panel,output);
      else message.textContent='Search details changed. Search again to see current prices.';
    } catch(error) {if(current===panel)message.textContent=error.message;}
    finally {
      panel.busy=false;
      for(const control of form.querySelectorAll('button'))control.disabled=false;
    }
  }
  function finishEdit(panel) {
    panel.editing=null;
    const form=panel.view.querySelector('#inventory-search');
    if(!form)return;
    form.reset();
    showFields(panel,form.elements.namedItem('category').value);
    panel.view.querySelector('[data-inventory-editor-title]').textContent='Watch this search';
    panel.view.querySelector('[data-inventory-save]').textContent='Save watch';
    panel.view.querySelector('[data-inventory-command="cancel-edit"]').hidden=true;
  }
  function editWatch(panel,id) {
    const watch=panel.watches.find(item=>item.id===id);
    const form=panel.view.querySelector('#inventory-search');
    if(!watch || !form || !Object.hasOwn(panel.feeds,watch.query.category)) {
      panel.view.querySelector('[data-inventory-message]').textContent='This supplier is disconnected. Reconnect it before editing this watch.';
      return;
    }
    panel.editing={id:watch.id,revision:watch.revision};
    form.elements.namedItem('category').value=watch.query.category;
    showFields(panel,watch.query.category);
    for(const [key,value] of Object.entries(watch.query)) {
      const field=form.elements.namedItem(key);
      if(field)field.value=value;
    }
    form.elements.namedItem('target').value=watch.target;
    form.elements.namedItem('interval').value=String(watch.intervalHours);
    panel.view.querySelector('[data-inventory-editor-title]').textContent='Edit watch';
    panel.view.querySelector('[data-inventory-save]').textContent='Save changes';
    panel.view.querySelector('[data-inventory-command="cancel-edit"]').hidden=false;
    panel.view.querySelector('[data-inventory-result-message]').textContent='Update the search, target, or frequency, then save your changes.';
    form.scrollIntoView?.({block:'start'});
    form.elements.namedItem('category').focus();
  }
  async function command(panel,event) {
    const control=event.target.closest('[data-inventory-command]');
    if(!control || panel.busy || panel.loading)return;
    const action=control.dataset.inventoryCommand,id=control.dataset.inventoryId;
    if(action==='refresh')return refresh(panel,{notice:'Watches and alerts refreshed.'});
    if(action==='edit')return editWatch(panel,id);
    if(action==='cancel-edit') {
      finishEdit(panel);
      await refresh(panel,{notice:'Editing canceled.'});
      panel.view.querySelector('[data-inventory-heading]').focus({preventScroll:true});
      return;
    }
    if(action==='remove' && !window.confirm('Remove this watch and its price alerts?'))return;
    const status=panel.view.querySelector('[data-inventory-message]');
    control.disabled=true;
    panel.busy=true;
    status.textContent=action==='check'?'Checking the live feed…':'Updating watches…';
    try {
      const output=await api(action,{id});
      if(current!==panel)return;
      if(action==='remove' && panel.editing?.id===id)finishEdit(panel);
      const notice=action==='check'?statusText[output.watch.status]:({read:'Alerts marked as read.',pause:'Watch paused.',resume:'Watch resumed.',remove:'Watch removed.'})[action];
      await refresh(panel,{notice});
      if(!control.isConnected && current===panel){
        const replacement=id?panel.view.querySelector(`[data-inventory-id="${id}"][data-inventory-command="${action==='pause'?'resume':action==='resume'?'pause':action}"]`):null;
        (replacement || panel.view.querySelector('[data-inventory-heading]')).focus({preventScroll:true});
      }
    } catch(error) {if(current===panel)status.textContent=error.message;}
    finally {control.disabled=false;panel.busy=false;}
  }
  return {
    mount(root,account,trip) {
      if(!root)return;
      const changed=!current || current.account!==account || current.destination!==trip.destination || current.start!==trip.start || current.end!==trip.end || current.party!==trip.travelers;
      if(changed)current=newPanel(account,trip);
      if(current.view.parentNode!==root)root.append(current.view);
      if(changed && account)refresh(current);
    },
    refresh() {
      if(current?.account && !current.busy && !document.hidden)refresh(current,{quiet:true});
    },
  };
}
