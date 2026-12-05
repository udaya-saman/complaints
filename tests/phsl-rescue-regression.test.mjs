import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../workbook-2.11.0.js',import.meta.url),'utf8');
test('PHSL Master Sheet rescue is included in the published workbook worker',()=>{
 new vm.Script(source);
 for(const feature of ['PHSL_COLUMNS','phslHeaderRow','phslDataRow','complaintCoverage','rescueHints','rescueValid'])
  assert.ok(source.includes(feature),feature);
});
test('Area Coach never determines import eligibility',()=>{
 assert.ok(source.includes('sourceAreaCoach:coachValue'));
 assert.ok(!source.includes("reason:'coachOutletMismatch'"));
 assert.ok(!source.includes("reason:'otherCoach'"));
});
