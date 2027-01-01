const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../../node_modules/.media-verification/node_modules/playwright-core');
const { setTimeout: sleep } = require('node:timers/promises');

async function run() {
  const exe = path.resolve(process.argv[2]);
  const id = process.argv[3] || 'unpacked';
  const port = Number(process.argv[4] || 9321);
  const fixture = path.resolve('desktop/build/verification', id);
  const downloads = path.join(fixture, 'downloads');
  const user = path.join(fixture, 'profile');
  fs.mkdirSync(downloads, { recursive: true });
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(path.join(user, 'settings.json'), JSON.stringify({ settings: { theme: 'dark', folder: downloads }, history: [] }));
  const origin = 'http://127.0.0.1:' + port;
  const app = spawn(exe, ['--remote-debugging-port=' + port, '--user-data-dir=' + user], { stdio: 'ignore', windowsHide: true });
  app.on('error', console.error);
  let browser;
  try {
    for (let n=0; n<240; n++) {
      try {
        const res=await fetch(origin+'/json/version');
        if(res.ok) break;
      } catch {}
      await sleep(500);
    }
    browser = await chromium.connectOverCDP(origin, { timeout: 5000 });
    const context = browser.contexts()[0];
    let page = context.pages().find(p => p.url().startsWith('mediaapp:'));
    if (!page) page = await context.waitForEvent('page', { timeout: 10000 });
    await page.getByRole('heading', { name:'유튜브 다운로드' }).waitFor({timeout:15000});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.getByRole('button', { name:'설정', exact:true }).click();
    await page.getByText('확인 중…', {exact:true}).first().waitFor({state:'hidden',timeout:20000});
    for(const tool of ['yt-dlp','FFmpeg','FFprobe','Deno']) {
      const value=await page.locator('dl div').filter({has:page.getByText(tool,{exact:true})}).locator('dd').innerText();
      assert.ok(value && !value.includes('실행할 수 없음'),tool);
    }
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    if (!id.includes('portable')) {
      const duplicate = spawn(exe, ['--user-data-dir=' + user], { stdio:'ignore', windowsHide:true });
      assert.equal(await Promise.race([new Promise(resolve=>duplicate.once('exit',resolve)),sleep(25000).then(()=> 'timeout')]),0);
    }
    assert.equal(context.pages().filter(p=>p.url().startsWith('mediaapp:')).length,1);
    console.log(id + ': launched, tool versions and persisted theme passed' + (id.includes('portable') ? '.' : ', including duplicate instance.'));

    const ffmpeg=path.resolve('desktop/tools-bin/ffmpeg.exe');
    const ffprobe=path.resolve('desktop/tools-bin/ffprobe.exe');
    const source=path.join(fixture,'input.mp4');
    execFileSync(ffmpeg,['-y','-v','error','-f','lavfi','-i','testsrc2=size=640x480:rate=15','-f','lavfi','-i','sine=frequency=500','-t','2','-c:v','libx264','-threads','2','-c:a','aac',source]);
    await page.getByRole('button',{name:'파일 변환',exact:true}).click();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.setInterceptDrags',{enabled:true});
    const bounds=await page.locator('.dropzone').boundingBox();
    const dragData={items:[],files:[source],dragOperationsMask:1};
    for(const type of ['dragEnter','dragOver','drop']) await cdp.send('Input.dispatchDragEvent',{type,x:bounds.x+15,y:bounds.y+15,data:dragData});
    await page.getByText('input.mp4',{exact:true}).waitFor({timeout:15000});
    await page.getByLabel('저장 파일명').fill('local검증');
    await page.getByRole('button',{name:'360p',exact:true}).click();
    await page.getByRole('button',{name:'변환 시작',exact:true}).click();
    await page.getByText('저장 완료',{exact:true}).waitFor({timeout:30000});
    function probe(file) {
      return JSON.parse(execFileSync(ffprobe,['-v','error','-show_streams','-of','json',file])).streams;
    }
    const local=path.join(downloads,'local검증.mp4');
    assert.equal(probe(local)[0].height,360);
    execFileSync(ffmpeg,['-v','error','-i',local,'-f','null','-']);
    console.log(id + ': local MP4 conversion, 360p and decode passed.');
    await page.getByRole('button',{name:'MP3',exact:true}).click();
    await page.getByRole('button',{name:'256 kbps',exact:true}).click();
    await page.getByRole('button',{name:'변환 시작',exact:true}).click();
    await page.getByText('저장 완료',{exact:true}).waitFor({timeout:30000});
    const localAudio = path.join(downloads,'local검증.mp3');
    assert.equal(Number(probe(localAudio)[0].bit_rate),256000);
    await page.getByRole('button',{name:'변환 시작',exact:true}).click();
    await page.getByText('저장 완료',{exact:true}).waitFor({timeout:30000});
    assert.ok(fs.existsSync(path.join(downloads,'local검증 (1).mp3')));
    console.log(id + ': local MP3 and filename collision passed.');

    if (process.env.MEDIA_VERIFY_YT === '1') {
      await page.getByRole('button',{name:'유튜브 다운로드',exact:true}).click();
      await page.getByLabel('유튜브 링크').fill('https://example.com/watch?v=aqz-KE-bpKQ');
      await page.getByRole('button',{name:'분석',exact:true}).click();
      await page.getByText('지원되는 단일 YouTube 영상 링크를 입력하세요.',{exact:true}).waitFor();
      await page.getByLabel('유튜브 링크').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
      await page.getByRole('button',{name:'분석',exact:true}).click();
      await page.getByText(/Big Buck Bunny 60fps 4K/).first().waitFor({timeout:55000});
      await page.getByRole('button',{name:'2160p',exact:true}).waitFor({timeout:5000});
      console.log(id + ': YouTube title and 2160p source option verified.');
      const quality = Number(process.env.MEDIA_VERIFY_QUALITY ?? '360');
      const original = page.getByRole('button',{name:'원본 유지',exact:true});
      assert.equal(await original.getAttribute('aria-pressed'),'true');
      await page.getByRole('button',{name:'호환성 우선',exact:true}).click();
      const gpu = page.getByRole('checkbox',{name:'GPU 가속 사용'});
      assert.equal(await gpu.isChecked(),false);
      await original.click();
      await gpu.waitFor({state:'hidden'});
      for (const format of ['mp4','mp3']) {
        if (format === 'mp4') await page.getByRole('button',{name:quality+'p',exact:true}).click();
        else await page.getByRole('button',{name:'MP3',exact:true}).click();
        await page.getByLabel('저장 파일명').fill('youtube검증');
        await page.getByRole('button',{name:'다운로드 시작',exact:true}).click();
        await page.getByText('저장 완료',{exact:true}).or(page.getByText('작업 실패',{exact:true})).waitFor({timeout:180000});
        const snapshot = await page.evaluate(() => document.querySelector('.job')?.innerText + '\n' + document.querySelector('.error')?.textContent);
        assert.match(snapshot,/저장 완료/);
        const file=path.join(downloads,'youtube검증.'+format);
        const streams=probe(file);
        if(format==='mp4') {assert.equal(streams[0].height,quality);assert.equal(streams[1].codec_name,'aac');}
        else {assert.equal(streams[0].codec_name,'mp3');assert.equal(Number(streams[0].bit_rate),192000);}
        execFileSync(ffmpeg,['-v','error','-i',file,'-t','3','-f','null','-']);
        console.log(id + ': YouTube ' + format + ' saved and decoded.');
      }
      await page.getByRole('button',{name:'다운로드 시작',exact:true}).click();
      await page.getByRole('button',{name:'작업 취소',exact:true}).click();
      await page.getByText('작업 취소됨',{exact:true}).waitFor({timeout:30000});
      for (let index=0; index<30 && fs.readdirSync(path.join(user,'media-work')).length; index++) await sleep(100);
      assert.deepEqual(fs.readdirSync(path.join(user,'media-work')),[]);
      await page.getByRole('button',{name:'설정',exact:true}).click();
      await page.getByRole('button',{name:'yt-dlp 업데이트 확인',exact:true}).click();
      await page.getByText(/최신 버전입니다|업데이트 완료/).waitFor({timeout:30000});
      console.log(id + ': active cancellation cleanup and official update check passed.');
    }
    await page.getByRole('button',{name:'다운로드 기록',exact:true}).click();
    await page.getByText('local검증.mp4',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
  } finally {
    if(browser) {
      const session = await browser.newBrowserCDPSession().catch(()=>null);
      await session?.send('Browser.close').catch(()=>{});
      await browser.close().catch(()=>{});
    }
    if(app.exitCode===null && app.pid) {
      try { execFileSync('taskkill.exe',['/pid',String(app.pid),'/t','/f'],{stdio:'ignore'}); } catch{}
    }
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
