import fs from 'fs';
import path from 'path';

const settle = async (milliseconds = 25) => {
    await new Promise((resolve) => setTimeout(resolve, milliseconds));
};

test('keeps the generic control mounted while microphone acquisition is pending', async () => {
    document.body.innerHTML = '<textarea id="message"></textarea>';
    Object.defineProperty(HTMLElement.prototype, 'getClientRects', {
        configurable: true,
        value: () => [{ width: 240, height: 40 }],
    });
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ top: 20, right: 260, bottom: 60, left: 20, width: 240, height: 40 }),
    });
    window.requestAnimationFrame = (callback) => window.setTimeout(callback, 0);

    const track = {
        kind: 'audio',
        label: 'Test microphone',
        readyState: 'live',
        enabled: true,
        muted: false,
        addEventListener: jest.fn(),
        stop: jest.fn(function stop() {
            this.readyState = 'ended';
        }),
    };
    const stream = { active: true, getAudioTracks: () => [track], getTracks: () => [track] };
    let resolveMicrophone;
    Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
            getUserMedia: jest.fn(
                () =>
                    new Promise((resolve) => {
                        resolveMicrophone = () => resolve(stream);
                    })
            ),
        },
    });
    window.MediaRecorder = class {
        constructor() {
            this.listeners = {};
            this.state = 'inactive';
            this.mimeType = 'audio/webm';
        }
        addEventListener(name, callback) {
            this.listeners[name] = callback;
        }
        start() {
            this.state = 'recording';
        }
        stop() {
            this.state = 'inactive';
            this.listeners.dataavailable?.({ data: new Blob([new Uint8Array(2048)], { type: 'audio/webm' }) });
            this.listeners.stop?.();
        }
    };
    window.chrome = {
        runtime: {
            getManifest: () => ({ version: '0.3.0' }),
            lastError: null,
            sendMessage: (message, callback) => callback({ ok: true, attemptId: message.attemptId, status: 200, transcript: 'spoken words', timings: {} }),
        },
        storage: {
            sync: {
                clear: jest.fn(),
                get: (key, callback) => callback({ [key]: key === 'vipassana_voice_prompts' ? [{ title: 'Default', content: '' }] : key === 'vipassana_voice_selected_prompt' ? 0 : false }),
                set: (_values, callback) => callback?.(),
            },
        },
    };

    window.eval(fs.readFileSync(path.resolve(process.cwd(), 'public/content.js'), 'utf8'));
    const input = document.querySelector('#message');
    input.focus();
    await settle();
    const root = document.querySelector('[data-vipassana-voice-root]');
    const button = root.querySelector('[data-vipassana-voice-control="button"]');

    button.focus();
    button.click();
    await settle();

    expect(root.isConnected).toBe(true);
    expect(document.querySelectorAll('[data-vipassana-voice-root]')).toHaveLength(1);

    resolveMicrophone();
    await settle();
    input.remove();
    await settle();
    expect(root.isConnected).toBe(true);
    button.click();
    await settle(75);
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-UI-001');
});
