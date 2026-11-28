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

  test('should normalize multiple image files from chooseImage', async () => {
    AdapterUniapp();
    uniMock.chooseImage = vi.fn(() =>
      Promise.resolve({
        errMsg: 'chooseImage:ok',
        tempFilePaths: ['http://tmp/1.jpg', 'http://tmp/2.png'],
        tempFiles: [
          { path: 'http://tmp/1.jpg', size: 61857 },
          { path: 'http://tmp/2.png', size: 73547 }
        ]
      })
    );

    const files = await useUploader.selectFile({ method: 'chooseImage', config: { count: 2 } });

    expect(files).toHaveLength(2);
    expect(files.map(({ name }) => name)).toEqual(['1.jpg', '2.png']);
    expect(files.map(({ mimeType }) => mimeType)).toEqual(['image/jpeg', 'image/png']);
  });

  test('should normalize single video from chooseVideo', async () => {
    AdapterUniapp();
    uniMock.chooseVideo = vi.fn(() =>
      Promise.resolve({
        errMsg: 'chooseVideo:ok',
        tempFilePath: 'http://tmp/v.mp4',
        size: 5504935,
        duration: 2.9324,
        width: 0,
        height: 0,
        thumbTempFilePath: 'http://tmp/thumb.jpg'
      })
    );

    const files = await useUploader.selectFile({ method: 'chooseVideo' });

    expect(files).toHaveLength(1);
    expect(files[0].file.path).toBe('http://tmp/v.mp4');
    expect(files[0].file.tempFilePath).toBe('http://tmp/v.mp4');
    expect(files[0].file.size).toBe(5504935);
    expect(files[0].name).toBe('v.mp4');
    expect(files[0].mimeType).toBe('video/mp4');
  });

  test('should normalize chooseMedia tempFiles for videos and images', async () => {
    AdapterUniapp();
    const video1 = { tempFilePath: 'http://tmp/v1.mp4', size: 5504935, fileType: 'video' };
    const video2 = { tempFilePath: 'http://tmp/v2.mp4', size: 5504935, fileType: 'video' };
    const image = { tempFilePath: 'http://tmp/i.png', size: 61857, fileType: 'image' };
    uniMock.chooseMedia = vi
      .fn()
      .mockResolvedValueOnce({
        errMsg: 'chooseMedia:ok',
        failedCount: 0,
        type: 'video',
        tempFiles: [video1, video2]
      })
      .mockResolvedValueOnce({
        errMsg: 'chooseMedia:ok',
        failedCount: 0,
        type: 'image',
        tempFiles: [image]
      });

    const videos = await useUploader.selectFile({ method: 'chooseMedia' });
    expect(videos).toHaveLength(2);
    expect(videos.map(({ file, name }) => [file.path, name])).toEqual([
      ['http://tmp/v1.mp4', 'v1.mp4'],
      ['http://tmp/v2.mp4', 'v2.mp4']
    ]);
    expect(videos.map(({ mimeType }) => mimeType)).toEqual(['video/mp4', 'video/mp4']);

    const images = await useUploader.selectFile({ method: 'chooseMedia' });
    expect(images).toHaveLength(1);
    expect(images[0].file).toBe(image);
    expect(images[0].name).toBe('i.png');
    expect(images[0].mimeType).toBe('image/png');
  });

  test('should throw when method api is unavailable', async () => {
    AdapterUniapp();
    // 移除上一用例注入的 mock，使 chooseMedia 视为不可用 API
    delete uniMock.chooseMedia;
    await expect(useUploader.selectFile({ method: 'chooseMedia' })).rejects.toThrow();
  });

  test('should add uniapp tempFile converter', () => {
    AdapterUniapp();
    const converter = useUploader.converters.find(({ name }) => name === 'uniapp-file');
    expect(converter).toBeTruthy();
    const tempFile: any = { path: '/tmp/a.png', size: 100, type: 'image/png' };
    expect(converter!.is({ file: tempFile })).toBeTruthy();
    expect(converter!.convert({ file: tempFile, name: 'a.png' })).toBe(tempFile);
    expect(tempFile.name).toBe('a.png');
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
