import UniappEventSource from '@/UniappEventSource';
import AdapterUniapp from '@/index';
import { useAutoRequest, useSSE, useUploader } from 'alova/client';

const uniMock = (global as any).uni;

describe('uniapp hooks config', () => {
  test('should set useSSE.EventSource to UniappEventSource', () => {
    AdapterUniapp();
    expect(useSSE.EventSource).toBe(UniappEventSource);
  });

  test('should select files via uni.chooseImage by default', async () => {
    AdapterUniapp();
    const tempFile = { path: '/tmp/a.png', size: 100 };
    uniMock.chooseImage = vi.fn(() => Promise.resolve({ tempFiles: [tempFile] }));

    const files = await useUploader.selectFile();

    expect(uniMock.chooseImage).toHaveBeenCalledTimes(1);
    expect(files).toHaveLength(1);
    expect(files[0].file).toBe(tempFile);
    // chooseImage 不返回 name，回退为路径中的文件名
    expect(files[0].name).toBe('a.png');
  });

  test('should use method and pass config to the chosen uni API', async () => {
    AdapterUniapp();
    const tempFile = { path: '/tmp/a.png', size: 100, name: 'a.png', type: 'png' };
    uniMock.chooseMessageFile = vi.fn(() => Promise.resolve({ tempFiles: [tempFile] }));

    const files = await useUploader.selectFile({ method: 'chooseMessageFile', config: { type: 'image', count: 5 } });

    expect(uniMock.chooseMessageFile).toHaveBeenCalledTimes(1);
    const options = uniMock.chooseMessageFile.mock.calls[0][0];
    expect(options.type).toBe('image');
    expect(options.count).toBe(5);
    expect(files).toHaveLength(1);
    expect(files[0].file).toBe(tempFile);
    expect(files[0].name).toBe('a.png');
  });

  test('should normalize tempFilePaths from chooseImage', async () => {
    AdapterUniapp();
    uniMock.chooseImage = vi.fn(() => Promise.resolve({ tempFilePaths: ['/tmp/x.jpg'] }));

    const files = await useUploader.selectFile({ method: 'chooseImage' });

    expect(files).toHaveLength(1);
    expect(files[0].file.path).toBe('/tmp/x.jpg');
    expect(files[0].name).toBe('x.jpg');
  });

  test('should throw when method api is unavailable', async () => {
    AdapterUniapp();
    // chooseMedia 未注入到 uni mock，视为不可用 API
    await expect(useUploader.selectFile({ method: 'chooseMedia' })).rejects.toThrow();
  });

  test('should add uniapp tempFile converter', () => {
    AdapterUniapp();
    const converter = useUploader.converters.find(({ name }) => name === 'uniapp-file');
    expect(converter).toBeTruthy();
    const tempFile = { path: '/tmp/a.png', size: 100, name: 'a.png', type: 'image/png' };
    expect(converter!.is({ file: tempFile })).toBeTruthy();
    expect(converter!.convert({ file: tempFile })).toBe(tempFile);
  });

  test('should remove browser-only converters unavailable in mini program', () => {
    AdapterUniapp();
    const names = useUploader.converters.map(({ name }) => name);
    expect(names).not.toContain('HTMLCanvasElement');
    expect(names).not.toContain('File');
    expect(names).not.toContain('Blob');
    expect(names).not.toContain('ArrayBuffer');
    expect(names).toContain('uniapp-file');
    expect(names).toContain('base64');
  });

  test('should bind network/focus/visibility listeners via uni APIs', () => {
    AdapterUniapp();
    const notify = vi.fn();

    let networkCb: any;
    uniMock.onNetworkStatusChange = vi.fn((cb: any) => (networkCb = cb));
    uniMock.offNetworkStatusChange = vi.fn();
    const offNetwork = useAutoRequest.onNetwork(notify, {} as any);
    expect(uniMock.onNetworkStatusChange).toHaveBeenCalledTimes(1);
    networkCb({ isConnected: true });
    expect(notify).toHaveBeenCalledTimes(1);
    networkCb({ isConnected: false });
    expect(notify).toHaveBeenCalledTimes(1);
    offNetwork();
    expect(uniMock.offNetworkStatusChange).toHaveBeenCalledTimes(1);

    let appShowCb: any;
    uniMock.onAppShow = vi.fn((cb: any) => (appShowCb = cb));
    uniMock.offAppShow = vi.fn();
    const offFocus = useAutoRequest.onFocus(notify, {} as any);
    expect(uniMock.onAppShow).toHaveBeenCalledTimes(1);
    appShowCb();
    expect(notify).toHaveBeenCalledTimes(2);
    offFocus();
    expect(uniMock.offAppShow).toHaveBeenCalledTimes(1);

    // onVisibility also binds to app show
    uniMock.onAppShow = vi.fn((cb: any) => (appShowCb = cb));
    const offVisibility = useAutoRequest.onVisibility(notify, {} as any);
    expect(uniMock.onAppShow).toHaveBeenCalledTimes(1);
    appShowCb();
    expect(notify).toHaveBeenCalledTimes(3);
    offVisibility();
  });
});
