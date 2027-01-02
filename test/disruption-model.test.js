import test from 'node:test';
import assert from 'node:assert/strict';
import { createDisruption, normalizeBooking, normalizeDisruption, activeDisruptions } from '../disruption-model.js';

test('creates bounded provider-neutral disruption records',()=>{
  const disruption=createDisruption({
    key:'delay-1',
    kind:'delay',
    status:'open',
    severity:'warning',
    source:'manual',
    bookingKey:'flight-1',
    day:0,
    title:'Flight delayed',
    detail:'Departures are 45 minutes later.',
    previous:{time:'09:00'},
    next:{time:'09:45'},
  });
  assert.equal(disruption.kind,'delay');
  assert.equal(disruption.previous.time,'09:00');
  assert.equal(disruption.next.time,'09:45');
  assert.throws(()=>createDisruption({key:'bad',kind:'unknown',title:'Bad'}));
});

test('normalizes legacy bookings and keeps active disruptions separate',()=>{
  const legacy={key:'booking-1',name:'Hotel',kind:'stay',status:'confirmed',day:1,time:'',reference:'',notes:'',activityKey:''};
  const booking=normalizeBooking(legacy);
  assert.equal(booking.provider,undefined);
  assert.equal(booking.externalId,undefined);
  assert.equal(normalizeBooking({...legacy,kind:'invalid'}),null);
  const open=normalizeDisruption({key:'d-1',kind:'weather',status:'open',severity:'warning',source:'forecast',title:'Rain likely',day:1});
  const resolved=normalizeDisruption({key:'d-2',kind:'closure',status:'resolved',severity:'critical',source:'manual',title:'Museum closed',resolvedAt:'2027-01-01T00:00:00Z'});
  assert.equal(activeDisruptions({disruptions:[open,resolved]}).length,1);
  assert.equal(normalizeDisruption({key:'bad'}),null);
});
