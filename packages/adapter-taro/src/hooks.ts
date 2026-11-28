import Taro from '@tarojs/taro';
import { useAutoRequest, useSSE, useUploader } from 'alova/client';
import { createAssert, isFn, isObject, isString } from '@alova/shared';
import TaroEventSource from './TaroEventSource';

type SelectFileOptions = Parameters<typeof useUploader.selectFile>[0];

type TaroFileApi = (options?: Record<string, any>) => Promise<any>;
const taroApis = Taro as unknown as Record<string, TaroFileApi>;
const assert: ReturnType<typeof createAssert> = createAssert('adapter-taro');

/**
 * File-selection APIs return incompatible shapes:
 * - chooseImage: `tempFilePaths[]` and `tempFiles[{ path }]`
 * - chooseVideo: a single `tempFilePath` with metadata on the response
 * - chooseMedia: `tempFiles[{ tempFilePath, fileType }]`
 * Normalize all of them into file objects with a `path` field for the converter below.
 */
const fileMimeTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v'
};
const getFileName = (path: string) => path.split('?')[0].split('/').pop() || 'file';
const getMimeType = (file: any, path: string) => {
  if (file.type) {
    return file.type;
  }
  const ext = (getFileName(path).split('.').pop() || '').toLowerCase();
  return fileMimeTypes[ext] || (file.fileType ? `${file.fileType}/*` : undefined);
};
const normalizeTempFiles = (res: any = {}) => {
  let rawFiles: any[] = [];
  if (res.tempFiles?.length) {
    rawFiles = res.tempFiles;
  } else if (res.tempFilePaths?.length) {
    rawFiles = res.tempFilePaths.map((path: string) => ({ path }));
  } else if (res.tempFilePath) {
    rawFiles = [
      {
        path: res.tempFilePath,
        tempFilePath: res.tempFilePath,
        fileType: 'video',
        size: res.size,
        duration: res.duration,
        width: res.width,
        height: res.height,
        thumbTempFilePath: res.thumbTempFilePath
      }
    ];
  }
  return rawFiles.map((file: any) => {
    const path = file.path || file.tempFilePath || '';
    if (!file.path && path) {
      file.path = path;
    }
    return {
      file,
      name: file.name || getFileName(path),
      mimeType: getMimeType(file, path)
    };
  });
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
  is: (rawFile: any) => isObject(rawFile?.file) && isString(rawFile.file.path || rawFile.file.tempFilePath),
  convert: (rawFile: any) => {
    const file = rawFile.file;
    if (!file.path && file.tempFilePath) {
      file.path = file.tempFilePath;
    }
    // useUploader builds filesData with `file.name` (i.e. convertedFile.name), but the
    // temp files returned by the taro selection APIs usually only have path/size and
    // carry the name on rawFile. Copy it onto the file so handlers in batch/each mode
    // don't receive name=undefined.
    if (!file.name && rawFile.name) {
      file.name = rawFile.name;
    }
    return file;
  }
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
