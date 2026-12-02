import assert from 'node:assert/strict';
import {parseArchiveRows} from '../api/archive-date.js';
assert.equal(parseArchiveRows([], 'https://example.com/'),null);
assert.equal(parseArchiveRows([['timestamp','original'],['20200102000000','https://example.com/'],['20100102000000','https://example.com/']], 'https://example.com/').date,'2010-01-02T00:00:00Z');
assert.throws(()=>parseArchiveRows({error:'failure'},'https://example.com/'));
console.log('Archive evidence regression passed');
