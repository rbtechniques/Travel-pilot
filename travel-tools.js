import { bookingAlerts, bookingMismatches, conflicts, openingWarnings, daysBetween, dateAt, localDate, tripTimeZone } from './planner.js';
import { weatherAdvisories } from './weather.js';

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
    return weatherAdvisories(day).filter(alert=>!weatherAdvisories(old).includes(alert)).map(alert=>`${day.date}: ${alert}`);
  });
}

export function tripAlertDetails(trip, forecast) {
  const alerts=[];
  const dateForDay=day=>Number.isInteger(day) && day>=0 && day<daysBetween(trip.start,trip.end)?dateAt(trip.start,day):undefined;
  for(const booking of bookingAlerts(trip))alerts.push({message:`Cancelled booking: ${booking.name}`,kind:'booking',group:'Bookings',bookingKey:booking.key,date:dateForDay(booking.day)});
  for(const booking of bookingMismatches(trip))alerts.push({message:`Review booking dates or linked activity: ${booking.name}`,kind:'booking',group:'Bookings',bookingKey:booking.key,date:dateForDay(booking.day)});
  for(const [a,b] of conflicts(trip.activities))alerts.push({message:`Schedule conflict: ${a.name} and ${b.name}`,kind:'day',group:'Itinerary',day:a.day,date:dateForDay(a.day)});
  for(const activity of openingWarnings(trip.activities))alerts.push({message:`Check opening hours: ${activity.name}`,kind:'day',group:'Itinerary',day:activity.day,date:dateForDay(activity.day)});
  for(const day of forecast?.days || [])if(day.date>=trip.start && day.date<=trip.end)for(const warning of weatherAdvisories(day))alerts.push({message:`${day.date}: ${warning}`,kind:'day',group:'Weather',day:daysBetween(trip.start,day.date)-1,date:day.date});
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
