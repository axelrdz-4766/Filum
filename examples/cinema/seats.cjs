const test = require('node:test');
const assert = require('node:assert/strict');
for (const sala of ['North', 'South']) {
  const reservar = require('./' + sala + '.js');
  test(sala + ' available', () => assert.equal(reservar(2), 'Booked'));
  test(sala + ' full', () => assert.equal(reservar(0), sala === 'North' ? 'No seats left' : 'Sold out'));
}
