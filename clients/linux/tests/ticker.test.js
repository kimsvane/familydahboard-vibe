'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const ticker = require('../src/ticker');

test('standard er skiftende beskeder uden animation', () => {
  assert.equal(ticker.modeOf(null), 'rotate');
  assert.equal(ticker.modeOf({}), 'rotate');
  assert.equal(ticker.modeOf({ display: {} }), 'rotate');
});

test('kun det udtrykkelige valg giver rullende ticker', () => {
  assert.equal(ticker.modeOf({ display: { ticker: 'scroll' } }), 'scroll');
  assert.equal(ticker.modeOf({ display: { ticker: 'rotate' } }), 'rotate');
  assert.equal(ticker.modeOf({ display: { ticker: 'nonsense' } }), 'rotate');
});

test('udtrykkeligt valg kan slå bundstriben helt fra', () => {
  assert.equal(ticker.modeOf({ display: { ticker: 'off' } }), 'off');
});
