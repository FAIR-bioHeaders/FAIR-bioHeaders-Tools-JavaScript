// SPDX-License-Identifier: MPL-2.0
/** Exact adopted D9/D10 shared corpus, read through the public engine-backed API; metadata and transport are separate paths. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {inspectBytes,inspectStream,validateMetadata} from '../src/index.js';
import {selectSchema} from '../src/selection.js';
import {validateRecord} from '../src/validate.js';
import {loadHeaderYaml} from '../src/yaml.js';
import {HeaderError} from '../src/errors.js';
const root=new URL('../reader-policy/',import.meta.url);
const data=JSON.parse(readFileSync(new URL('cases.json',root)));
for(const entry of data.cases) test(`adopted policy ${entry.id}`,async()=>{
 const bytes=readFileSync(new URL(entry.file,root));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
 let observed; let findings=[]; let outcome;
 if(entry.operation==='metadata'){
  const format=entry.serialization==='yaml'||entry.file.endsWith('.yaml')?'yaml':'json';
  const reading=await validateMetadata(bytes,{format});
  if(entry.rule==='V3'&&reading.selection)assert.equal(reading.selection.release,'v0.4.0');
  observed=reading.valid;findings=reading.diagnostics;outcome=reading.outcome;
 }else{
  const container=entry.format==='fhp-fasta'?'fasta':entry.format==='fhgff3'?'gff3':entry.format;
  const reading=await inspectBytes(bytes,{container});observed=reading.valid;findings=reading.diagnostics;outcome=reading.outcome;
  async function* chunks(){for(let n=0;n<bytes.length;n+=7)yield bytes.subarray(n,n+7);}
  const streamed=await inspectStream(chunks(),{container});
  assert.equal(streamed.valid,observed,'stream and byte reader agree');
  assert.equal(streamed.json.replace(/"provenance":.*$/s,''),reading.json.replace(/"provenance":.*$/s,''),'the streamed report is the in-memory report');
 }
 assert.equal(observed,entry.expected==='valid',entry.id);
 if(entry.rule==='V4')assert.equal(outcome,'unsupported','unknown or absent type release must be unsupported, not generic rejection');
 if(entry.expected==='invalid'&&['R1','R4','R12'].includes(entry.rule))assert.ok(findings.some(x=>x.severity==='error'&&(x.rule===entry.rule||x.message.includes(entry.rule))),entry.id+': rejection must name its primary reader policy: '+JSON.stringify(findings.map(x=>[x.code,x.rule])));
});

const counterparts=JSON.parse(readFileSync(new URL('counterparts.json',root))).vectors;
for(const entry of counterparts)test(`canonical counterpart ${entry.id}`,async()=>{
 const bytes=readFileSync(new URL('counterparts/'+entry.file,root));
 const expectedDigest=JSON.parse(readFileSync(new URL('retirement-crosswalk.json',root))).cases.find(x=>x.replacedBy===entry.id).replacementSha256;
 assert.equal(createHash('sha256').update(bytes).digest('hex'),expectedDigest);
 const container=entry.format==='fhp-fasta'?'fasta':entry.format==='fhgff3'?'gff3':entry.format;
 const reading=await inspectBytes(bytes,{container});
 assert.equal(reading.valid,entry.expected==='valid',reading.errors.join('; '));
 if(entry.expected==='valid'){
  assert.equal(reading.checksum.computed,entry.checksum);
  for(const [key,value]of Object.entries(entry.metadata??{}))assert.deepEqual(reading.metadata[key],value);
 }
 if(entry.result==='unsupported-version')assert.equal(reading.outcome,'unsupported');
});

test('opaque extension checksum names do not acquire R4 semantics',async()=>{
 const record=JSON.parse(readFileSync(new URL('payloads/fhr-metadata-canonical-checksum.json',root)));
 record['x-opaque']={checksum:'not-a-standard-checksum',nested:[{checksum:false,count:0}]};
 const before=JSON.stringify(record);
 assert.equal((await validateMetadata(record)).valid,true,'engine');
 assert.equal(validateRecord(record,selectSchema(record)).valid,true,'JavaScript reference');
 assert.equal(JSON.stringify(record),before,'runtime validation preserves supplied extension values');
});

test('complete policy and counterpart ledgers cannot silently disappear',()=>{
 assert.equal(data.cases.length,64);
 assert.equal(new Set(data.cases.map(x=>x.id)).size,64);
 const retired=JSON.parse(readFileSync(new URL('retirement-crosswalk.json',root))).cases;
 assert.equal(retired.length,78);
 assert.deepEqual(counterparts.map(x=>x.id).sort(),retired.map(x=>x.replacedBy).sort());
 for(const entry of counterparts){
  const source=retired.find(x=>x.replacedBy===entry.id);
  assert.equal(entry.file,source.replacementFile);
  assert.equal(entry.expected,source.expected);
 }
});
test('BOM does not exempt forbidden YAML document syntax',()=>{
 for(const source of ['\uFEFF---\na: 1\n','\uFEFF%YAML 1.2\n---\na: 1\n']){
  assert.throws(()=>loadHeaderYaml(source),error=>error instanceof HeaderError&&error.rule==='R12');
 }
 assert.equal(loadHeaderYaml('text: |\n  ---\n  %YAML 1.2\n').metadata.text,'---\n%YAML 1.2\n');
});
