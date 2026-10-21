import TaroEventSource from '@/TaroEventSource';
import AdapterTaro from '@/adapterVue';
import Taro from '@tarojs/taro';
import { useAutoRequest, useSSE, useUploader } from 'alova/client';

vi.mock('@tarojs/taro');

const taroMock = Taro as any;

describe('taro hooks config', () => {
  test('should set useSSE.EventSource to TaroEventSource', () => {
    AdapterTaro();
    expect(useSSE.EventSource).toBe(TaroEventSource);
  });

  test('should select files via Taro.chooseImage by default', async () => {
    AdapterTaro();
    const tempFile = { path: '/tmp/a.png', size: 100 };
    taroMock.chooseImage = vi.fn(() => Promise.resolve({ tempFiles: [tempFile] }));

    const files = await useUploader.selectFile();

    expect(taroMock.chooseImage).toHaveBeenCalledTimes(1);
    expect(files).toHaveLength(1);
    expect(files[0].file).toBe(tempFile);
    // chooseImage 不返回 name，回退为路径中的文件名
    expect(files[0].name).toBe('a.png');
  });

  test('should use method and pass config to the chosen taro API', async () => {
    AdapterTaro();
    const tempFile = { path: '/tmp/a.png', size: 100, name: 'a.png', type: 'png' };
    taroMock.chooseMessageFile = vi.fn(() => Promise.resolve({ tempFiles: [tempFile] }));

    const files = await useUploader.selectFile({ method: 'chooseMessageFile', config: { type: 'image', count: 5 } });

    expect(taroMock.chooseMessageFile).toHaveBeenCalledTimes(1);
    const options = taroMock.chooseMessageFile.mock.calls[0][0];
    expect(options.type).toBe('image');
    expect(options.count).toBe(5);
    expect(files).toHaveLength(1);
    expect(files[0].file).toBe(tempFile);
    expect(files[0].name).toBe('a.png');
  });

  test('should normalize tempFilePaths from chooseImage', async () => {
    AdapterTaro();
    taroMock.chooseImage = vi.fn(() => Promise.resolve({ tempFilePaths: ['/tmp/x.jpg'] }));

    const files = await useUploader.selectFile({ method: 'chooseImage' });

    expect(files).toHaveLength(1);
    expect(files[0].file.path).toBe('/tmp/x.jpg');
    expect(files[0].name).toBe('x.jpg');
  });

  test('should throw when method api is unavailable', async () => {
    AdapterTaro();
    // chooseMedia 被 auto-mock 替换为空函数，删除后视为不可用 API
    delete taroMock.chooseMedia;
    await expect(useUploader.selectFile({ method: 'chooseMedia' })).rejects.toThrow();
  });

  test('should add taro tempFile converter', () => {
    AdapterTaro();
    const converter = useUploader.converters.find(({ name }) => name === 'taro-file');
    expect(converter).toBeTruthy();
    const tempFile = { path: '/tmp/a.png', size: 100, name: 'a.png', type: 'image/png' };
    expect(converter!.is({ file: tempFile })).toBeTruthy();
    expect(converter!.convert({ file: tempFile })).toBe(tempFile);
  });

  test('should remove browser-only converters unavailable in mini program', () => {
    AdapterTaro();
    const names = useUploader.converters.map(({ name }) => name);
    expect(names).not.toContain('HTMLCanvasElement');
    expect(names).not.toContain('File');
    expect(names).not.toContain('Blob');
    expect(names).not.toContain('ArrayBuffer');
    expect(names).toContain('taro-file');
    expect(names).toContain('base64');
  });

  test('should bind network/focus/visibility listeners via Taro APIs', () => {
    AdapterTaro();
    const notify = vi.fn();

    let networkCb: any;
    taroMock.onNetworkStatusChange = vi.fn((cb: any) => (networkCb = cb));
    taroMock.offNetworkStatusChange = vi.fn();
    const offNetwork = useAutoRequest.onNetwork(notify, {} as any);
    expect(taroMock.onNetworkStatusChange).toHaveBeenCalledTimes(1);
    networkCb({ isConnected: true });
    expect(notify).toHaveBeenCalledTimes(1);
    networkCb({ isConnected: false });
    expect(notify).toHaveBeenCalledTimes(1);
    offNetwork();
    expect(taroMock.offNetworkStatusChange).toHaveBeenCalledTimes(1);

    let appShowCb: any;
    taroMock.onAppShow = vi.fn((cb: any) => (appShowCb = cb));
    taroMock.offAppShow = vi.fn();
    const offFocus = useAutoRequest.onFocus(notify, {} as any);
    expect(taroMock.onAppShow).toHaveBeenCalledTimes(1);
    appShowCb();
    expect(notify).toHaveBeenCalledTimes(2);
    offFocus();
    expect(taroMock.offAppShow).toHaveBeenCalledTimes(1);

    taroMock.onAppShow = vi.fn((cb: any) => (appShowCb = cb));
    const offVisibility = useAutoRequest.onVisibility(notify, {} as any);
    expect(taroMock.onAppShow).toHaveBeenCalledTimes(1);
    appShowCb();
    expect(notify).toHaveBeenCalledTimes(3);
    offVisibility();
  });
});
