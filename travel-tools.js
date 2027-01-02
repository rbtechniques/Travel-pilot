import { bookingAlerts, bookingMismatches, conflicts, openingWarnings, daysBetween, dateAt, localDate, tripTimeZone, minutes, timeString, travelMinutes } from './planner.js';
import { weatherAdvisories } from './weather.js';
import { activeDisruptions } from './disruption-model.js';

export function tripCountdown(trip, now = new Date()) {
  const today=localDate(now,tripTimeZone(trip));
  if(today>trip.end)return 'Trip completed';
  if(today>=trip.start)return 'Your trip is underway';
  const days=daysBetween(today,trip.start)-1;
  return `${days} day${days===1?'':'s'} until departure`;
}

export function forecastChanges(previous, current, trip) {
  if(!previous || previous.locationKey!==current.locationKey)return [];
  return current.days.filter(day=>day.date>=trip.start && day.date<=trip.end).flatMap(day=>{
    const old=previous.days.find(item=>item.date===day.date);
    if(!old)return [];
    const fields={'Thunderstorms forecast':'code','Precipitation likely':'precipitationProbability','Strong winds forecast':'wind'};
    return weatherAdvisories(day).filter(alert=>Number.isFinite(old[fields[alert]]) && !weatherAdvisories(old).includes(alert)).map(alert=>`${day.date}: ${alert}`);
  });
}

export function tripAlertDetails(trip, forecast) {
  const alerts=[];
  const dateForDay=day=>Number.isInteger(day) && day>=0 && day<daysBetween(trip.start,trip.end)?dateAt(trip.start,day):undefined;
  for(const booking of bookingAlerts(trip))alerts.push({message:`Cancelled booking: ${booking.name}`,detail:'Review the booking and any linked plans, then mark it resolved.',kind:'booking',group:'Bookings',bookingKey:booking.key,date:dateForDay(booking.day)});
  for(const booking of bookingMismatches(trip)) {
    const activity=trip.activities.find(item=>item.key===booking.activityKey);
    const detail=activity?`Linked activity ${activity.name} is on day ${activity.day+1}; this booking is on day ${booking.day+1}.`:'The linked activity is no longer in the itinerary.';
    alerts.push({message:`Review booking dates or linked activity: ${booking.name}`,detail,kind:'booking',group:'Bookings',bookingKey:booking.key,date:dateForDay(booking.day)});
  }
  for(const disruption of activeDisruptions(trip)) {
    if(disruption.kind==='cancellation')continue;
    const day=disruption.day ?? trip.bookings?.find(booking=>booking.key===disruption.bookingKey)?.day ?? trip.activities?.find(activity=>activity.key===disruption.activityKey)?.day ?? null;
    alerts.push({message:disruption.title,detail:disruption.detail||`Severity: ${disruption.severity}.`,kind:'disruption',group:'Disruptions',bookingKey:disruption.bookingKey||undefined,disruptionKey:disruption.key,day:Number.isInteger(day)?day:undefined,date:Number.isInteger(day)?dateForDay(day):undefined});
  }
  for(const [a,b] of conflicts(trip.activities)) {
    const travel=travelMinutes(a,b), shortfall=minutes(a.time)+a.duration+travel-minutes(b.time);
    alerts.push({message:`Schedule conflict: ${a.name} and ${b.name}`,detail:`${a.time} and ${b.time} starts leave ${shortfall} minutes too little between plans, allowing for ${travel} minutes estimated travel.`,kind:'day',group:'Itinerary',day:a.day,date:dateForDay(a.day)});
  }
  for(const activity of openingWarnings(trip.activities)) {
    const start=minutes(activity.time), end=start+Number(activity.duration), reasons=[];
    if(Number.isFinite(activity.open) && start<activity.open*60)reasons.push(`before the estimated ${timeString(Math.round(activity.open*60))} opening`);
    if(Number.isFinite(activity.close) && end>activity.close*60)reasons.push(`after the estimated ${timeString(Math.round(activity.close*60))} closing`);
    if(end>1440)reasons.push('after midnight');
    alerts.push({message:`Check opening hours: ${activity.name}`,detail:`Scheduled at ${activity.time} for ${activity.duration} minutes; it starts or ends ${reasons.join(' and ')}.`,kind:'day',group:'Itinerary',day:activity.day,date:dateForDay(activity.day)});
  }
  for(const day of forecast?.days || [])if(day.date>=trip.start && day.date<=trip.end)for(const warning of weatherAdvisories(day)) {
    const detail=warning==='Precipitation likely'?`${Math.round(day.precipitationProbability)}% chance of precipitation.`:warning==='Strong winds forecast'?`Forecast maximum wind: ${Math.round(day.wind)} km/h.`:'Review outdoor plans for this day.';
    alerts.push({message:`${day.date}: ${warning}`,detail,kind:'day',group:'Weather',day:daysBetween(trip.start,day.date)-1,date:day.date});
  }
  return alerts;
}

export function tripAlerts(trip, forecast) {
  return tripAlertDetails(trip,forecast).map(alert=>alert.message);
}

export function convertCurrency(amount, rate) {
  if(!Number.isFinite(amount)||amount<0||amount>1e9||!Number.isFinite(rate)||rate<=0||rate>1e6)return null;
  return amount*rate;
}
export function splitBill(amount, tip, people) {
  if(!Number.isFinite(amount)||amount<0||amount>1e9||!Number.isFinite(tip)||tip<0||tip>1000||!Number.isInteger(people)||people<1||people>100)return null;
  return {total:amount*(1+tip/100),perPerson:amount*(1+tip/100)/people};
}
