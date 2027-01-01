<!-- coderabbit-ai-generated:v1 -->

# TravelPilot

A local trip planning dashboard for building and adjusting an itinerary.

## Run

Requires Node.js 18 or later. Run `npm start` and open `http://localhost:3000`. Run `npm test` for the planner tests. No dependencies or API keys are required.

Trip data is stored in the browser's local storage. Edit trip details to rebuild suggestions, add your own activities, and use an activity's menu to remove it or replace it with its saved backup.

## Planning assumptions

The Lisbon itinerary uses a small built-in sample catalog. Other destinations get generic prompts to customize. Times, location groupings, travel durations, and prices are planning estimates; check opening hours, routes, prices, and availability before booking. Amounts are in USD, and unknown activity costs are excluded from totals.

The assistant answers a limited set of questions using local rules and the saved itinerary. It does not call an AI model or monitor live bookings, weather, or disruptions. Changes must be entered by the traveler.
