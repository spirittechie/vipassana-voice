#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const DEBUG_PORT = 9342;
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function findChromeForTesting() {
    if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
    const roots = [path.join(os.homedir(), '.cache/puppeteer/chrome'), path.join(os.homedir(), '.cache/ms-playwright')];
    const candidates = [];
    for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        for (const entry of fs.readdirSync(root)) {
            candidates.push(path.join(root, entry, 'chrome-linux64/chrome'));
            candidates.push(path.join(root, entry, 'chrome-linux/chrome'));
        }
    }
    const chrome = candidates.filter(fs.existsSync).sort().at(-1);
    if (!chrome) throw new Error('Chrome for Testing was not found. Set CHROME_PATH.');
    return chrome;
}

function connectCdp(webSocketDebuggerUrl) {
    const socket = new WebSocket(webSocketDebuggerUrl);
    let sequence = 0;
    const pending = new Map();
    socket.on('message', (raw) => {
        const message = JSON.parse(raw.toString());
        if (!message.id || !pending.has(message.id)) return;
        const waiter = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) waiter.reject(new Error(message.error.message));
        else waiter.resolve(message.result);
    });
    return {
        ready: new Promise((resolve, reject) => {
            socket.once('open', resolve);
            socket.once('error', reject);
        }),
        call(method, params = {}) {
            const id = ++sequence;
            return new Promise((resolve, reject) => {
                pending.set(id, { resolve, reject });
                socket.send(JSON.stringify({ id, method, params }));
            });
        },
        close: () => socket.close(),
    };
}

async function getTargets() {
    return new Promise((resolve, reject) => {
        http
            .get(`http://127.0.0.1:${DEBUG_PORT}/json`, (response) => {
                let body = '';
                response.on('data', (chunk) => (body += chunk));
                response.on('end', () => resolve(JSON.parse(body)));
            })
            .on('error', reject);
    });
}

async function evaluate(cdp, expression) {
    const result = await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
}

async function waitForWorker() {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        try {
            const targets = await getTargets();
            for (const target of targets.filter((item) => item.type === 'service_worker' && item.url.endsWith('/background.js'))) {
                const cdp = connectCdp(target.webSocketDebuggerUrl);
                await cdp.ready;
                const ready = await evaluate(cdp, `typeof postTranscriptionRequest === 'function' && typeof chrome.storage?.sync === 'object'`);
                if (ready) return cdp;
                cdp.close();
            }
        } catch (error) {
            // Chrome may not have opened its debugging socket or extension APIs yet.
        }
        await delay(100);
    }
    throw new Error('Vipassana Voice service worker APIs did not start.');
}

async function waitForPage() {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        try {
            const target = (await getTargets()).find((item) => item.type === 'page');
            if (target) {
                const cdp = connectCdp(target.webSocketDebuggerUrl);
                await cdp.ready;
                return cdp;
            }
        } catch (error) {
            // Chrome may not have opened its debugging socket yet.
        }
        await delay(100);
    }
    throw new Error('Chrome page target did not start.');
}

async function waitForValue(cdp, expression, timeout = 10000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        try {
            const value = await evaluate(cdp, expression);
            if (value) return value;
        } catch (error) {
            // The page or extension may still be transitioning.
        }
        await delay(100);
    }
    return null;
}

async function main() {
    assert.ok(fs.existsSync(path.join(BUILD, 'manifest.json')), 'Run npm run build first.');
    const requests = [];
    const server = http.createServer((request, response) => {
        if (request.method === 'GET') {
            response.writeHead(200, { 'Content-Type': 'text/html' });
            response.end('<!doctype html><html><body><textarea id="editor" style="width:400px;height:100px"></textarea></body></html>');
            return;
        }
        let bytes = 0;
        request.on('data', (chunk) => (bytes += chunk.length));
        request.on('end', () => {
            requests.push({ path: request.url, bytes, attemptId: request.headers['x-vipassana-attempt-id'] || null });
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ text: 'loopback transcript' }));
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    const chromePath = findChromeForTesting();
    const port = server.address().port;
    const pageUrl = `http://127.0.0.1:${port}/test`;
    const endpoint = `http://127.0.0.1:${port}/success`;
    const temporaryRoot = fs.mkdtempSync(path.join('/tmp/opencode', 'vipassana-reload-integration-'));
    const extensionPath = path.join(temporaryRoot, 'extension');
    const profilePath = path.join(temporaryRoot, 'profile');
    fs.cpSync(BUILD, extensionPath, { recursive: true });
    const manifestPath = path.join(extensionPath, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.host_permissions = ['http://127.0.0.1/*'];
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 4)}\n`);

    const chrome = spawn(
        chromePath,
        [
            '--headless=new',
            '--no-sandbox',
            '--remote-allow-origins=*',
            `--remote-debugging-port=${DEBUG_PORT}`,
            `--user-data-dir=${profilePath}`,
            `--disable-extensions-except=${extensionPath}`,
            `--load-extension=${extensionPath}`,
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            '--autoplay-policy=no-user-gesture-required',
            'about:blank',
        ],
        { stdio: ['ignore', 'ignore', 'pipe'] }
    );

    let worker;
    let page;
    try {
        worker = await waitForWorker();
        await evaluate(
            worker,
            `new Promise(resolve => chrome.storage.sync.set({transcription_api_url:${JSON.stringify(endpoint)},api_token:''}, resolve))`
        );
        page = await waitForPage();
        await page.call('Page.enable');
        await page.call('Page.navigate', { url: pageUrl });
        assert.equal(
            await waitForValue(page, `document.readyState === 'complete' && Boolean(document.querySelector('#editor'))`),
            true
        );
        assert.equal(
            await waitForValue(
                page,
                `(() => {
                    const editor = document.querySelector('#editor');
                    editor.focus();
                    editor.dispatchEvent(new FocusEvent('focusin', {bubbles:true}));
                    return Boolean(document.querySelector('[data-vipassana-voice-control="button"]'));
                })()`
            ),
            true
        );

        await evaluate(page, `document.querySelector('[data-vipassana-voice-control="button"]').click()`);
        await delay(1000);
        await evaluate(worker, `chrome.runtime.reload(); true`).catch(() => true);
        await delay(500);
        await evaluate(page, `document.querySelector('[data-vipassana-voice-control="button"]').click()`);
        const status =
            (await waitForValue(page, `document.querySelector('#vipassana-voice-status')?.textContent || ''`)) || '';

        assert.match(status, /\[WTC-MSG-001\]/);
        assert.match(status, /Refresh this page/);
        assert.doesNotMatch(status, /WTC-INT-001/);
        assert.equal(requests.length, 0, 'Invalidated attempts must not reach the transcription endpoint.');

        console.log(
            JSON.stringify(
                {
                    ok: true,
                    chrome: chromePath,
                    case: 'extension reload during active recording',
                    status,
                    loopbackRequests: requests.length,
                },
                null,
                2
            )
        );
    } finally {
        worker?.close();
        page?.close();
        chrome.kill('SIGTERM');
        server.close();
    }
}

main().catch((error) => {
    console.error(error.stack || error);
    process.exitCode = 1;
});
