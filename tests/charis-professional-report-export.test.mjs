import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {buildCampaignReportXlsx} from '../lib/analytics/report-xlsx.ts';
import {reportSchema,reportCsv} from '../lib/analytics/report.ts';

function unzip(buffer){
 const files=new Map();let offset=0;
 while(offset+4<buffer.length&&buffer.readUInt32LE(offset)===0x04034b50){
  const size=buffer.readUInt32LE(offset+18),nameLength=buffer.readUInt16LE(offset+26),extraLength=buffer.readUInt16LE(offset+28);
  const name=buffer.toString('utf8',offset+30,offset+30+nameLength);
  const start=offset+30+nameLength+extraLength;
  files.set(name,inflateRawSync(buffer.subarray(start,start+size)).toString('utf8'));
  offset=start+size;
 }
 return files;
}
const report=reportSchema.parse({
 generated_at:'2026-12-21T18:00:00.000Z',total_runs:1,
 totals:{recipients:12,attempts:12,submitted:10,accepted:10,delivered:9,opened:4,clicked:2,bounced:1,complained:0,unsubscribed:0,failed:1,unknown:0,skipped:0,waiting:0},
 runs:[{id:'40000000-0000-4000-8000-000000000001',name:'Monthly update',provider:'sendbyte',status:'completed',created_at:'2026-12-21T10:00:00.000Z',scheduled_at:null,recipients:12,attempts:12,submitted:10,accepted:10,delivered:9,opened:4,clicked:2,bounced:1,complained:0,unsubscribed:0,failed:1,unknown:0,skipped:0,waiting:0}],
 daily:[{day:'2026-12-21',runs:1,recipients:12,submitted:10,delivered:9}]
});
const detail={engagement:{open_events:6,unique_openers:4,click_events:3,unique_clickers:2},failure_reasons:[{outcome:'Failed',reason:'provider_rate_limit',count:1}]};

test('management workbook contains styled summary, filterable campaign details and daily trend',()=>{
 const buffer=buildCampaignReportXlsx(report,detail,'2026-12-01 to 2026-12-21');
 assert.equal(buffer.readUInt32LE(0),0x04034b50);
 const files=unzip(buffer);
 assert.ok(files.has('xl/workbook.xml'));
 assert.ok(files.has('xl/styles.xml'));
 assert.match(files.get('xl/workbook.xml'),/Management Summary/);
 assert.match(files.get('xl/workbook.xml'),/Campaign Details/);
 assert.match(files.get('xl/workbook.xml'),/Daily Trend/);
 assert.match(files.get('xl/worksheets/sheet1.xml'),/CHARIS MICROFINANCE BANK/);
 assert.match(files.get('xl/worksheets/sheet2.xml'),/autoFilter/);
 assert.match(files.get('xl/worksheets/sheet2.xml'),/Monthly update/);
 assert.match(files.get('xl/worksheets/sheet3.xml'),/2026-12-21/);
});
test('campaign names remain text cells and are not executable spreadsheet formulas',()=>{
 const unsafe=reportSchema.parse({...report,runs:report.runs.map(run=>({...run,name:'=HYPERLINK("https://example.com","open")'}))});
 const files=unzip(buildCampaignReportXlsx(unsafe,detail,'2026-12-01 to 2026-12-21'));
 const sheet=files.get('xl/worksheets/sheet2.xml');
 assert.match(sheet,/t="inlineStr"/);
 assert.doesNotMatch(sheet,/<f>/);
 assert.match(sheet,/HYPERLINK/);
});

test('CSV export uses management-friendly labels, WAT timestamps and a totals row',()=>{
 const csv=reportCsv(report);
 assert.match(csv,/"Campaign ID","Campaign","Email provider"/);
 assert.match(csv,/Report totals/);
 assert.match(csv,/Provider accepted/);
 const unsafe=reportSchema.parse({...report,runs:report.runs.map(run=>({...run,name:'=HYPERLINK("https://example.com","open")'}))});
 assert.match(reportCsv(unsafe),/"'=HYPERLINK/);
});
