import { bookingAlerts, bookingMismatches, conflicts, openingWarnings, daysBetween, localDate, tripTimeZone } from './planner.js';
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

export function tripAlerts(trip, forecast) {
  const alerts=[];
  for(const booking of bookingAlerts(trip))alerts.push(`Cancelled booking: ${booking.name}`);
  for(const booking of bookingMismatches(trip))alerts.push(`Review booking dates or linked activity: ${booking.name}`);
  for(const [a,b] of conflicts(trip.activities))alerts.push(`Schedule conflict: ${a.name} and ${b.name}`);
  for(const activity of openingWarnings(trip.activities))alerts.push(`Check opening hours: ${activity.name}`);
  for(const day of forecast?.days || [])if(day.date>=trip.start && day.date<=trip.end)for(const warning of weatherAdvisories(day))alerts.push(`${day.date}: ${warning}`);
  return alerts;
}

export function convertCurrency(amount, rate) {
  if(!Number.isFinite(amount)||amount<0||amount>1e9||!Number.isFinite(rate)||rate<=0||rate>1e6)return null;
  return amount*rate;
}
export function splitBill(amount, tip, people) {
  if(!Number.isFinite(amount)||amount<0||amount>1e9||!Number.isFinite(tip)||tip<0||tip>1000||!Number.isInteger(people)||people<1||people>100)return null;
  return {total:amount*(1+tip/100),perPerson:amount*(1+tip/100)/people};
}
