import Taro from '@tarojs/taro';
import { useAutoRequest, useSSE, useUploader } from 'alova/client';
import { createAssert, isFn, isObject, isString } from '@alova/shared';
import TaroEventSource from './TaroEventSource';

type SelectFileOptions = Parameters<typeof useUploader.selectFile>[0];

type TaroFileApi = (options?: Record<string, any>) => Promise<any>;
const taroApis = Taro as unknown as Record<string, TaroFileApi>;
const assert: ReturnType<typeof createAssert> = createAssert('adapter-taro');

/**
 * Normalizes the response of taro file-selection APIs into a unified AlovaRawFile list.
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
 * File selector for the taro platform:
 * `method` specifies which Taro API to use (chooseImage/chooseVideo/chooseMedia/chooseMessageFile/chooseFile),
 * defaulting to `chooseImage`; `config` is passed through to the corresponding API.
 * `accept`/`multiple` are ignored (`count` is controlled via `config`).
 */
const taroSelectFile = async ({ method = 'chooseImage', config }: SelectFileOptions = {}) => {
  const api = taroApis[method];
  assert(isFn(api), `unsupported selectFile method: ${method}`);
  const res = await api({ ...config });
  return normalizeTempFiles(res);
};

/**
 * Identifies temporary file objects selected by taro (with a `path` field),
 * used directly as the upload file.
 */
const taroFileConverter = {
  name: 'taro-file',
  is: (rawFile: any) => isObject(rawFile?.file) && isString(rawFile.file.path),
  convert: (rawFile: any) => rawFile.file
};

/**
 * Automatically injects platform-specific hook configurations inside the taro adapter:
 * - `useSSE.EventSource`: uses the taro EventSource implementation
 * - `useUploader.selectFile` / `useUploader.converters`: uses taro's file selection and type conversion
 * - `useAutoRequest.onNetwork` / `onFocus` / `onVisibility`: uses taro's network/foreground listeners
 */
export const setupHooks = () => {
  useSSE.EventSource = TaroEventSource;

  useUploader.selectFile = taroSelectFile;
  // On mini-program platforms, browser globals like HTMLCanvasElement/File/Blob/ArrayBuffer do not exist,
  // so the default converters' `is` checks would throw a ReferenceError when referencing these undefined globals.
  // Therefore we keep only the base64 converter and re-add the taro platform file converter.
  useUploader.converters = useUploader.converters.filter(({ name }) => name === 'base64');
  useUploader.converters.push(taroFileConverter);

  useAutoRequest.onNetwork = notify => {
    const handle = (res: any) => {
      res.isConnected && notify();
    };
    Taro.onNetworkStatusChange(handle);
    return () => Taro.offNetworkStatusChange(handle);
  };
  useAutoRequest.onFocus = notify => {
    const handle = () => notify();
    Taro.onAppShow(handle);
    return () => Taro.offAppShow(handle);
  };
  useAutoRequest.onVisibility = notify => {
    const handle = () => notify();
    Taro.onAppShow(handle);
    return () => Taro.offAppShow(handle);
  };
};
