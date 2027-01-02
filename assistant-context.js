import { dateAt, localDate, minutes, totals, tripTimeZone, expenseTotal, stayForNight, daysBetween } from './planner.js';

// Share only the fields needed to answer questions about the plan.
export function assistantContext(trip, selectedDay, now = new Date(), weather = null) {
  const timeZone = tripTimeZone(trip);
  const clip = (value, max = 100) => String(value ?? '').slice(0, max);
  const activities = [...trip.activities].sort((a,b) => a.day-b.day || minutes(a.time)-minutes(b.time));
  const bookings = [...(trip.bookings || [])].sort((a,b) => a.day-b.day);
  // Prefer the selected day when very large trips need to be trimmed.
  const prioritizeDay = items => [...items.filter(a => a.day === selectedDay), ...items.filter(a => a.day !== selectedDay)];
  return {
    boarding: clip(trip.boarding || ''),
    destination: clip(trip.destination),
    timeZone,
    localToday: localDate(now,timeZone),
    selectedDate: dateAt(trip.start,selectedDay),
    tripDates: [trip.start,trip.end],
    travelers: trip.travelers,
    interests: trip.interests.slice(0,10).map(value=>clip(value)),
    accommodation: {name:clip(trip.hotel),area:clip(trip.hotelArea)},
    nightlyStays: Array.from({length:Math.max(0,daysBetween(trip.start,trip.end)-1)},(_,day)=>stayForNight(trip,day)).map(stay=>({date:stay.date,name:clip(stay.name),area:clip(stay.area),estimatedCostUSD:stay.cost})),
    transportation: clip(trip.transport),
    budgetUSD: trip.budget,
    estimatedCostsUSD: totals(trip),
    actualSpendingUSD: expenseTotal(trip),
    unknownActivityCosts: activities.filter(a => a.cost == null).length,
    unknownTransportLegs: Number(trip.transportUnknown||0),
    activities: prioritizeDay(activities).slice(0,80).map(a => ({
      date: dateAt(trip.start,a.day), time:a.time, name:clip(a.name), area:clip(a.area),
      durationMinutes:a.duration, estimatedCostUSD:a.cost ?? null, backup:clip(a.backup), opensAtHour:a.open, closesAtHour:a.close,
    })),
    bookings: prioritizeDay(bookings).slice(0,40).map(b => ({
      date:dateAt(trip.start,b.day), time:b.time, name:clip(b.name), kind:b.kind, status:b.status,
      provider:b.provider||'manual', externalId:clip(b.externalId||'',40), lastCheckedAt:clip(b.lastCheckedAt||'',40),
      ...(b.price ? {price:{amount:b.price.amount,currency:clip(b.price.currency||'USD',12),confirmed:b.price.confirmed===true}} : {}),
      cancellationPolicy:clip(b.cancellationPolicy||'',250),
      linkedActivity:clip(activities.find(a=>a.key===b.activityKey)?.name),
    })),
    disruptions:(trip.disruptions||[]).filter(item=>item.status!== 'resolved').slice(0,100).map(item=>({
      kind:item.kind,status:item.status,severity:item.severity,source:clip(item.source,100),
      bookingKey:clip(item.bookingKey,200),activityKey:clip(item.activityKey,200),day:item.day,
      detectedAt:clip(item.detectedAt,40),title:clip(item.title,200),detail:clip(item.detail,500),
    })),
    ...(weather ? {weatherForecast:{location:clip([trip.weatherLocation?.name,trip.weatherLocation?.admin,trip.weatherLocation?.country].filter(Boolean).join(', '),250),timeZone:weather.timeZone,fetchedAt:new Date(weather.fetchedAt).toISOString(),days:weather.days.filter(day=>day.date>=trip.start && day.date<=trip.end).map(day=>({date:day.date,code:day.code,highC:day.high,lowC:day.low,precipitationProbability:day.precipitationProbability,windKmh:day.wind}))}} : {}),
    omittedActivities: Math.max(0,activities.length-80),
    omittedBookings: Math.max(0,bookings.length-40),
  };
}
