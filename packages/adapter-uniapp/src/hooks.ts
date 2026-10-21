import { useAutoRequest, useSSE, useUploader } from 'alova/client';
import { createAssert, isFn, isObject, isString } from '@alova/shared';
import UniappEventSource from './UniappEventSource';

type SelectFileOptions = Parameters<typeof useUploader.selectFile>[0];

type UniFileApi = (options?: Record<string, any>) => Promise<any>;
const uniApis = uni as unknown as Record<string, UniFileApi>;
const assert: ReturnType<typeof createAssert> = createAssert('adapter-uniapp');

/**
 * Normalizes the response of uni file-selection APIs into a unified AlovaRawFile list.
 * Different APIs return different fields: chooseImage/chooseMedia return `tempFiles`,
 * while chooseImage also returns `tempFilePaths`.
 */
const normalizeTempFiles = (res: any) => {
  const rawFiles = res.tempFiles || (res.tempFilePaths || []).map((path: string) => ({ path }));
  return (rawFiles || []).map((file: any) => ({
    file,
    name: file.name || (file.path || '').split('/').pop() || 'file',
    mimeType: file.type
  }));
};

/**
 * File selector for the uniapp platform:
 * `method` specifies which uni API to use (chooseImage/chooseVideo/chooseMedia/chooseMessageFile/chooseFile),
 * defaulting to `chooseImage`; `config` is passed through to the corresponding API.
 * `accept`/`multiple` are ignored (`count` is controlled via `config`).
 */
const uniappSelectFile = async ({ method = 'chooseImage', config }: SelectFileOptions = {}) => {
  const api = uniApis[method];
  assert(isFn(api), `unsupported selectFile method: ${method}`);
  const res = await api({ ...config });
  return normalizeTempFiles(res);
};

/**
 * Identifies temporary file objects selected by uniapp (with a `path` field),
 * used directly as the upload file.
 */
const uniappFileConverter = {
  name: 'uniapp-file',
  is: (rawFile: any) => isObject(rawFile?.file) && isString(rawFile.file.path),
  convert: (rawFile: any) => rawFile.file
};

/**
 * Automatically injects platform-specific hook configurations inside `AdapterUniapp`:
 * - `useSSE.EventSource`: uses the uniapp EventSource implementation
 * - `useUploader.selectFile` / `useUploader.converters`: uses uniapp's file selection and type conversion
 * - `useAutoRequest.onNetwork` / `onFocus` / `onVisibility`: uses uniapp's network/foreground listeners
 */
export const setupHooks = () => {
  useSSE.EventSource = UniappEventSource;

  useUploader.selectFile = uniappSelectFile;
  // On mini-program platforms, browser globals like HTMLCanvasElement/File/Blob/ArrayBuffer do not exist,
  // so the default converters' `is` checks would throw a ReferenceError when referencing these undefined globals.
  // Therefore we keep only the base64 converter and re-add the uniapp platform file converter.
  useUploader.converters = useUploader.converters.filter(({ name }) => name === 'base64');
  useUploader.converters.push(uniappFileConverter);

  useAutoRequest.onNetwork = notify => {
    const handle = (res: UniApp.OnNetworkStatusChangeSuccess) => {
      res.isConnected && notify();
    };
    uni.onNetworkStatusChange(handle);
    return () => uni.offNetworkStatusChange(handle);
  };
  useAutoRequest.onFocus = notify => {
    const handle = () => notify();
    uni.onAppShow(handle);
    return () => uni.offAppShow(handle);
  };
  useAutoRequest.onVisibility = notify => {
    const handle = () => notify();
    uni.onAppShow(handle);
    return () => uni.offAppShow(handle);
  };
};
