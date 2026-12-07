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

function findChromeForTesting() {
    if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
    const roots = [
        path.join(os.homedir(), '.cache/puppeteer/chrome'),
        path.join(os.homedir(), '.cache/ms-playwright'),
    ];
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

function startServer() {
    const requests = [];
    const server = http.createServer((request, response) => {
        const attemptId = request.headers['x-vipassana-attempt-id'] || null;
        let bytes = 0;
        request.on('data', (chunk) => (bytes += chunk.length));
        request.on('end', () => {
            requests.push({ path: request.url, attemptId, bytes });
            if (request.url === '/http-422') {
                response.writeHead(422, { 'Content-Type': 'application/json' });
                response.end('{"error":"controlled validation failure"}');
                return;
            }
            if (request.url === '/redirect') {
                response.writeHead(307, { Location: `http://localhost:${server.address().port}/success` });
                response.end();
                return;
            }
            const finish = () => {
                if (response.destroyed) return;
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify({ text: 'controlled transcript' }));
            };
            if (request.url === '/delay') setTimeout(finish, 26000);
            else finish();
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, port: server.address().port })));
}

async function getJson(url) {
    return new Promise((resolve, reject) => {
        http.get(url, (response) => {
            let body = '';
            response.on('data', (chunk) => (body += chunk));
            response.on('end', () => resolve(JSON.parse(body)));
        }).on('error', reject);
    });
}

function connectCdp(webSocketDebuggerUrl) {
    const socket = new WebSocket(webSocketDebuggerUrl);
    let sequence = 0;
    const pending = new Map();
    socket.on('message', (raw) => {
        const message = JSON.parse(raw.toString());
        if (!message.id || !pending.has(message.id)) return;
        const { resolve, reject } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
    });
    const ready = new Promise((resolve, reject) => {
        socket.once('open', resolve);
        socket.once('error', reject);
    });
    return {
        ready,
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

async function waitForWorker(port) {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        try {
            const targets = await getJson(`http://127.0.0.1:${port}/json`);
            for (const target of targets.filter((item) => item.type === 'service_worker' && item.url.endsWith('/background.js'))) {
                const cdp = connectCdp(target.webSocketDebuggerUrl);
                await cdp.ready;
                const probe = await cdp.call('Runtime.evaluate', { expression: 'typeof postTranscriptionRequest', returnByValue: true });
                if (probe.result.value === 'function') return cdp;
                cdp.close();
            }
        } catch (error) {
            // Chrome may not have opened its debugging socket yet.
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Vipassana Voice service worker did not start.');
}

async function evaluate(cdp, expression) {
    const result = await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
}

async function transcribe(cdp, endpoint, attemptId) {
    await evaluate(cdp, `new Promise(resolve => chrome.storage.sync.set({transcription_api_url:${JSON.stringify(endpoint)},api_token:''}, resolve))`);
    const message = {
        attemptId,
        audioDataUrl: `data:audio/webm;base64,${Buffer.from('controlled-audio').toString('base64')}`,
        fileType: 'audio/webm',
        fileName: 'recording.webm',
        prompt: 'Controlled integration test',
        translation: false,
    };
    return evaluate(cdp, `postTranscriptionRequest(${JSON.stringify(message)}).catch(error => errorEnvelope(error, ${JSON.stringify(attemptId)}))`);
}

async function main() {
    assert.ok(fs.existsSync(path.join(BUILD, 'manifest.json')), 'Run npm run build first.');
    const { server, requests, port } = await startServer();
    const temporaryRoot = fs.mkdtempSync(path.join('/tmp/opencode', 'vipassana-integration-'));
    const extensionPath = path.join(temporaryRoot, 'extension');
    const profilePath = path.join(temporaryRoot, 'profile');
    fs.cpSync(BUILD, extensionPath, { recursive: true });
    const manifestPath = path.join(extensionPath, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.host_permissions = ['http://127.0.0.1/*'];
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 4)}\n`);

    const debugPort = 9341;
    const chrome = spawn(findChromeForTesting(), [
        '--headless=new',
        '--no-sandbox',
        '--remote-allow-origins=*',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profilePath}`,
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });

    let cdp;
    try {
        cdp = await waitForWorker(debugPort);
        const base = `http://127.0.0.1:${port}`;

        const success = await transcribe(cdp, `${base}/success`, 'integration-success-001');
        assert.equal(success.ok, true);
        assert.equal(success.transcript, 'controlled transcript');
        assert.ok(requests.some((item) => item.attemptId === 'integration-success-001' && item.bytes > 0));

        const httpFailure = await transcribe(cdp, `${base}/http-422`, 'integration-http-422');
        assert.deepEqual([httpFailure.ok, httpFailure.code, httpFailure.details.httpStatus], [false, 'WTC-ASR-422', 422]);

        const redirect = await transcribe(cdp, `${base}/redirect`, 'integration-redirect');
        assert.equal(redirect.ok, false);
        assert.ok(['WTC-CFG-005', 'WTC-NET-003'].includes(redirect.code));

        const timeoutStarted = Date.now();
        const timeout = await transcribe(cdp, `${base}/delay`, 'integration-timeout-25s');
        assert.deepEqual([timeout.ok, timeout.code], [false, 'WTC-NET-002']);
        assert.ok(Date.now() - timeoutStarted >= 24500);

        const transport = await transcribe(cdp, 'http://127.0.0.1:1/unreachable', 'integration-transport');
        assert.deepEqual([transport.ok, transport.code], [false, 'WTC-NET-001']);

        console.log(JSON.stringify({
            ok: true,
            chrome: findChromeForTesting(),
            cases: ['success', 'http-422', 'cross-origin-redirect', '25-second-timeout', 'transport-failure'],
            correlatedAttemptId: requests.find((item) => item.attemptId === 'integration-success-001')?.attemptId,
        }, null, 2));
    } finally {
        cdp?.close();
        chrome.kill('SIGTERM');
        server.close();
    }
}

main().catch((error) => {
    console.error(error.stack || error);
    process.exitCode = 1;
});
