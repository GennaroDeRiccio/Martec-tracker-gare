import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Isolated synthetic fixture: no project config, backend connection or persisted data.
export async function captureMonitorPreview(browser) {
  const file=path.join(os.tmpdir(),`monitor-preview-${process.pid}.html`),shots={};
  let context;
  try {
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../monitor-preview.mjs',import.meta.url)),file]);
    let html=await fs.readFile(file,'utf8');
    html=html.replace("goToView('monitor');updateBadges();", "monitorCloud.payload.tenders[0].interestDeadline=today+'T12:00:00';monitorCloud.payload.tenders[0].messageDeadline=today+'T10:00:00';goToView('monitor');monitorNav.portal='cnr';monitorNav.item='preview-1';drawMonitor();updateBadges();");
    await fs.writeFile(file,html,{mode:0o600});
    context=await browser.newContext({viewport:{width:1440,height:1000},locale:'it-IT',timezoneId:'Europe/Rome'});
    await context.route('**/*',route=>['xhr','fetch'].includes(route.request().resourceType()) ? route.abort() : route.continue());
    const page=await context.newPage();
    await page.goto(pathToFileURL(file).href,{waitUntil:'load',timeout:15000});
    await page.locator('.mon-detail').waitFor({state:'visible',timeout:5000});
    shots.previewdesktop=(await page.screenshot({fullPage:true,timeout:5000})).toString('base64');
    await page.setViewportSize({width:402,height:874});
    shots.previewmobile=(await page.screenshot({fullPage:true,timeout:5000})).toString('base64');
    return shots;
  }finally{if(context)await context.close();await fs.unlink(file).catch(()=>{});}
}
