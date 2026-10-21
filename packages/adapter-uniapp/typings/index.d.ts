/// <reference path="../node_modules/@dcloudio/types/index.d.ts" />
import { MockResponse } from '@alova/mock';
import { AlovaGlobalCacheAdapter, AlovaRequestAdapter } from 'alova';
import VueHook from 'alova/vue';

/**
 * uni.request请求额外参数
 */
export type UniappRequestConfig = Omit<
  UniNamespace.RequestOptions,
  'url' | 'data' | 'header' | 'method' | 'timeout' | 'success' | 'fail' | 'complete'
>;

/**
 * uni.uploadFile额外参数
 */
export type UniappUploadConfig = Omit<
  UniNamespace.UploadFileOption,
  'url' | 'files' | 'file' | 'filePath' | 'name' | 'header' | 'formData' | 'timeout' | 'success' | 'fail' | 'complete'
>;

/**
 * uni.downloadFile额外参数
 */
export type UniappDownloadConfig = Omit<
  UniNamespace.DownloadFileOption,
  'url' | 'header' | 'timeout' | 'success' | 'fail' | 'complete'
>;

/**
 * 合并的请求配置参数
 */
export type UniappConfig = {
  /**
   * 请求类型，upload表示上传，download表示下载，不填写表示正常请求
   */
  requestType?: 'upload' | 'download';
} & UniappRequestConfig &
  UniappUploadConfig &
  UniappDownloadConfig;

/**
 * uniapp请求适配器
 */
export type UniappRequestAdapter = AlovaRequestAdapter<
  UniappConfig,
  | UniNamespace.RequestSuccessCallbackResult
  | UniNamespace.UploadFileSuccessCallbackResult
  | UniNamespace.DownloadSuccessData,
  UniNamespace.RequestSuccessCallbackResult['header']
>;

export interface AdapterUniappOptions {
  mockRequest?: AlovaRequestAdapter<any, any, any>;
}

/**
 * uniapp请求适配器
 */
export declare const uniappRequestAdapter: UniappRequestAdapter;
/**
 * uniapp L2存储适配器
 */
export declare const uniappL2CacheAdapter: AlovaGlobalCacheAdapter;

/**
 * 适配器集合
 * @param options 请求配置参数
 */
declare function AdapterUniapp(options?: AdapterUniappOptions): {
  statesHook: typeof VueHook;
  requestAdapter: UniappRequestAdapter;
  l2Cache: AlovaGlobalCacheAdapter;
};
export default AdapterUniapp;

/**
 * 模拟响应适配器，它用于@alova/mock中，让模拟请求时也能返回uniapp响应数据兼容的格式
 * @example
 * ```js
 * import AdapterUniapp, { uniappRequestAdapter } from '@alova/adapter-uniapp';
 *
 * const mockRequestAdapter = createAlovaMockAdapter([mocks], {
 *		delay: 1000,
 *		onMockResponse: mockResponse,
 *    httpAdapter: uniappRequestAdapter
 * });
 *	const alovaInst = createAlova({
 *		baseURL: 'http://xxx',
 *		...AdapterUniapp({
 *      mockAdapter: process.env.NODE_ENV === 'development' ? mockRequestAdapter : undefined
 *    }),
 *	});
 * ```
 */
export declare const uniappMockResponse: MockResponse<
  UniappConfig,
  | UniNamespace.RequestSuccessCallbackResult
  | UniNamespace.UploadFileSuccessCallbackResult
  | UniNamespace.DownloadSuccessData,
  UniNamespace.RequestSuccessCallbackResult['header']
>;

/**
 * 扩展原生 File 类型，添加小程序的本地文件路径。
 *
 * uni-app 重写了 `useUploader` 的 `selectFile`，在小程序端通过 `chooseImage` /
 * `chooseMedia` 等 API 选择文件后，会把平台返回的临时路径 `path` 直接挂载到
 * File 对象上，再作为 `uni.uploadFile` 的 `filePath` 传入。由于原生 DOM `File`
 * 类型没有 `path` 属性，在 TS 中取 `file.path` 会报错。这里通过全局接口合并
 * 进行扩展，只要项目中安装了 `@alova/adapter-uniapp`（其类型入口会自动被加载），
 * `File.path` 即可在编译期生效，无需额外声明。
 */
declare global {
  interface File {
    /**
     * 小程序端选择的临时文件本地路径，作为上传请求的 filePath 使用。
     */
    path: string;
  }
}

export {};
