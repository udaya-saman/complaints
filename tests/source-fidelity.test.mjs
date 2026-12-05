import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonicalOutlet,normalizeComplaint,detectHeaders} from '../parser-core.js';
test('distinct outlets and explicit aliases',()=>{for(const [s,w] of [["Kegalle",null],["Megalle","Megalle"],["Balangoda",null],["Alutgama","Aluthgama"],["Matra 02","Matara 2"],["Welipenna",null],["Akuresa","Akuressa"],["Welipena A","Welipenna A"]])assert.equal(canonicalOutlet(s),w);});
test('source and historical ownership are separate',()=>{const r=normalizeComplaint({A:'Tharanga',B:'Alutgama',C:'Actual complaint'},detectHeaders({A:'Area Coach',B:'Outlet',C:'Complaint Description'}),2,'2026-05');assert.equal(r.sourceOutlet,'Alutgama');assert.equal(r.sourceAreaCoach,'Tharanga');assert.equal(r.areaCoach,'Morris');assert.equal(r.sourceDescription,'Actual complaint');});

test('raw worksheet values are retained separately from display normalization',()=>{const r=normalizeComplaint({A:'Galle',B:'  Original description  ',C:'#N/A'},detectHeaders({A:'Outlet',B:'Complaint Description',C:'Customer Name'}),5,'2026-06');assert.equal(r.sourceFields.description,'  Original description  ');assert.equal(r.sourceFields.customerName,'#N/A');assert.equal(r.description,'Original description');assert.equal(r.customerName,'');});
