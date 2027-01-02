import { dateAt, daysBetween, dailyTotals, totals, itineraryText, stayForNight, minutes, tripTimeZone } from './planner.js';

function escapeHtml(value) {
  return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

export function finalTripSummary(trip) {
  const estimate=totals(trip);
  const lines=[`${trip.destination}: ${trip.start} to ${trip.end}`,`Timezone: ${tripTimeZone(trip)}`,`Estimated total: $${estimate.total} of $${trip.budget}`,`Transportation: ${trip.transport}`,`Accommodation: ${trip.hotel}`,'','Daily itinerary:'];
  for(let day=0;day<daysBetween(trip.start,trip.end);day++){
    const items=(trip.activities||[]).filter(activity=>activity.day===day).sort((a,b)=>minutes(a.time)-minutes(b.time));
    lines.push(`Day ${day+1} - ${dateAt(trip.start,day)}: ${items.length?items.map(item=>`${item.time} ${item.name}`).join('; ') :'No activities planned'} ($${dailyTotals(trip,day).total} estimated)`);
  }
  if(trip.bookings?.length)lines.push('', 'Bookings:', ...trip.bookings.map(booking=>`- ${booking.name} (${booking.status})`));
  lines.push('', 'Confirm availability, opening hours, routes, prices, and bookings before travel.');
  return lines.join('\n');
}

export function offlineDashboardHtml(trip) {
  const estimate=totals(trip);
  const count=daysBetween(trip.start,trip.end);
  const days=Array.from({length:count},(_,day)=>{
    const stay=stayForNight(trip,day);
    const items=(trip.activities||[]).filter(activity=>activity.day===day).sort((a,b)=>minutes(a.time)-minutes(b.time));
    const daily=dailyTotals(trip,day);
    return `<section><h2>Day ${day+1} — ${escapeHtml(dateAt(trip.start,day))}</h2>${stay?`<p><strong>Stay:</strong> ${escapeHtml(stay.name)} · ${escapeHtml(stay.area)} · $${stay.cost} / night</p>`:''}<p><strong>Estimated cost:</strong> $${daily.total}${daily.unknown?' + unknown costs':''}</p><ol>${items.length?items.map(item=>`<li><strong>${escapeHtml(item.time)} ${escapeHtml(item.name)}</strong><br>${escapeHtml(item.area||'Location to confirm')} · ${item.duration} minutes · ${item.cost==null?'Cost TBD':'$'+item.cost}${item.backup?`<br><em>Backup: ${escapeHtml(item.backup)}</em>`:''}</li>`).join(''):'<li>No activities planned</li>'}</ol></section>`;
  }).join('');
  const bookings=(trip.bookings||[]).length?(trip.bookings||[]).map(booking=>`<li><strong>${escapeHtml(booking.name)}</strong> — ${escapeHtml(booking.status)} · Day ${booking.day+1}${booking.time?` · ${escapeHtml(booking.time)}`:''}${booking.reference?` · Reference: ${escapeHtml(booking.reference)}`:''}</li>`).join(''):'<li>No bookings tracked</li>';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(trip.destination)} — TravelPilot</title><style>body{font-family:Arial,sans-serif;margin:0;color:#26332d;background:#f7f4ec}main{max-width:900px;margin:auto;padding:32px}header{border-bottom:1px solid #cbd4c9;padding-bottom:18px;margin-bottom:24px}section{border-bottom:1px solid #d9dfd6;padding:14px 0}h1,h2{color:#183d30}ol{padding-left:22px}li{margin:10px 0}.summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.summary div{border:1px solid #d9dfd6;padding:12px}.backup{margin-top:24px}@media print{body{background:white}main{padding:0}.summary{break-inside:avoid}}@media(max-width:600px){main{padding:18px}.summary{grid-template-columns:1fr}}</style></head><body><main><header><p>TRAVELPILOT · FINAL TRIP DASHBOARD</p><h1>${escapeHtml(trip.destination)}</h1><p>${escapeHtml(trip.start)} — ${escapeHtml(trip.end)} · ${escapeHtml(tripTimeZone(trip))}</p></header><div class="summary"><div><strong>Estimated trip cost</strong><p>$${estimate.total} of $${trip.budget}</p></div><div><strong>Transportation</strong><p>${escapeHtml(trip.transport)} · $${trip.transportCost}</p></div><div><strong>Accommodation</strong><p>${escapeHtml(trip.hotel)} · ${escapeHtml(trip.hotelArea)}</p></div><div><strong>Travelers</strong><p>${trip.travelers}</p></div></div>${days}<section><h2>Bookings</h2><ul>${bookings}</ul></section><section class="backup"><h2>Backup options</h2><ul>${(trip.activities||[]).filter(item=>item.backup).map(item=>`<li>${escapeHtml(item.name)}: ${escapeHtml(item.backup)}</li>`).join('')||'<li>No backup options recorded</li>'}</ul></section><p><strong>Important:</strong> Confirm availability, opening hours, routes, prices, and booking details before travel.</p></main></body></html>`;
}
