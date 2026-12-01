import { createAlova } from '@/index';
import { ProgressUpdater } from '~/typings';

const baseURL = process.env.NODE_BASE_URL as string;

/**
 * Create an alova instance whose progress handlers can be triggered manually,
 * so the throttling of upload/download progress events can be tested deterministically.
 */
const createProgressEnv = () => {
  const handlers: { download?: ProgressUpdater; upload?: ProgressUpdater } = {};
  let readyResolve: (() => void) | undefined;
  const ready = new Promise<void>(resolve => {
    readyResolve = resolve;
  });

  const alovaInst = createAlova({
    baseURL,
    cacheFor: {
      GET: 0,
      POST: 0
    },
    requestAdapter() {
      return {
        response: async () => ({ status: 200 }),
        headers: async () => ({}),
        onDownload(handler: ProgressUpdater) {
          handlers.download = handler;
          readyResolve?.();
        },
        onUpload(handler: ProgressUpdater) {
          handlers.upload = handler;
          readyResolve?.();
        },
        abort() {}
      };
    }
  });

  return { alovaInst, handlers, ready };
};

describe('upload and download progress throttling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('should throttle download progress events by 300ms by default', async () => {
    const { alovaInst, handlers, ready } = createProgressEnv();
    const Get = alovaInst.Get('/unit-test-download', {
      transform: () => 'downloaded'
    });
    const progressFn = vi.fn();
    const anotherProgressFn = vi.fn();
    Get.onDownload(progressFn);
    Get.onDownload(anotherProgressFn);
    const responsePromise = Get.send();
    await ready;

    // The first progress event is triggered immediately
    handlers.download!(1, 100);
    handlers.download!(2, 100);
    handlers.download!(3, 100);
    expect(progressFn).toHaveBeenCalledTimes(1);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 1, total: 100 });
    // All the bound handlers are throttled together
    expect(anotherProgressFn).toHaveBeenCalledTimes(1);

    // The throttle time is not reached yet
    await vi.advanceTimersByTimeAsync(299);
    expect(progressFn).toHaveBeenCalledTimes(1);

    // The latest progress in the throttle window is triggered when the window ends
    await vi.advanceTimersByTimeAsync(1);
    expect(progressFn).toHaveBeenCalledTimes(2);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 3, total: 100 });
    expect(anotherProgressFn).toHaveBeenCalledTimes(2);

    // The completed progress event is triggered immediately
    handlers.download!(100, 100);
    expect(progressFn).toHaveBeenCalledTimes(3);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 100, total: 100 });

    await responsePromise;
  });

  test('should not throttle progress events when set the throttle time to 0', async () => {
    const { alovaInst, handlers, ready } = createProgressEnv();
    const Get = alovaInst.Get('/unit-test-download', {
      transform: () => 'downloaded',
      progressThrottle: 0
    });
    const progressFn = vi.fn();
    Get.onDownload(progressFn);
    const responsePromise = Get.send();
    await ready;

    for (let i = 1; i <= 5; i += 1) {
      handlers.download!(i, 100);
    }
    expect(progressFn).toHaveBeenCalledTimes(5);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 5, total: 100 });

    await responsePromise;
  });

  test('should use the custom throttle time for download progress events', async () => {
    const { alovaInst, handlers, ready } = createProgressEnv();
    const Get = alovaInst.Get('/unit-test-download', {
      transform: () => 'downloaded',
      progressThrottle: 100
    });
    const progressFn = vi.fn();
    Get.onDownload(progressFn);
    const responsePromise = Get.send();
    await ready;

    handlers.download!(1, 100);
    handlers.download!(2, 100);
    await vi.advanceTimersByTimeAsync(99);
    expect(progressFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(progressFn).toHaveBeenCalledTimes(2);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 2, total: 100 });

    // A new leading progress event fires after another throttle window has elapsed
    await vi.advanceTimersByTimeAsync(100);
    handlers.download!(3, 100);
    expect(progressFn).toHaveBeenCalledTimes(3);
    handlers.download!(4, 100);
    await vi.advanceTimersByTimeAsync(100);
    expect(progressFn).toHaveBeenCalledTimes(4);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 4, total: 100 });

    await responsePromise;
  });

  test('should throttle upload progress events', async () => {
    const { alovaInst, handlers, ready } = createProgressEnv();
    const Post = alovaInst.Post('/unit-test-upload', 'upload data', {
      transform: () => 'uploaded'
    });
    const progressFn = vi.fn();
    Post.onUpload(progressFn);
    const responsePromise = Post.send();
    await ready;

    handlers.upload!(1, 10);
    handlers.upload!(2, 10);
    expect(progressFn).toHaveBeenCalledTimes(1);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 1, total: 10 });

    await vi.advanceTimersByTimeAsync(299);
    expect(progressFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(progressFn).toHaveBeenCalledTimes(2);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 2, total: 10 });

    await responsePromise;
  });

  test('should trigger the completed progress immediately and drop the pending event', async () => {
    const { alovaInst, handlers, ready } = createProgressEnv();
    const Get = alovaInst.Get('/unit-test-download', {
      transform: () => 'downloaded'
    });
    const progressFn = vi.fn();
    Get.onDownload(progressFn);
    const responsePromise = Get.send();
    await ready;

    handlers.download!(50, 100);
    handlers.download!(60, 100);
    // The completed progress event breaks through the throttle window to avoid the progress stuck
    handlers.download!(100, 100);
    expect(progressFn).toHaveBeenCalledTimes(2);
    expect(progressFn).toHaveBeenLastCalledWith({ loaded: 100, total: 100 });

    // The pending progress event is dropped to avoid a duplicated trigger
    await vi.advanceTimersByTimeAsync(300);
    expect(progressFn).toHaveBeenCalledTimes(2);

    await responsePromise;
  });
});
