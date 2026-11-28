import { AlovaGenerics, Method } from 'alova';
import { ExportedState, UseHookExposure } from '../general';
import { RequestHookConfig } from './useRequest';
import { DataSerializer } from './useSQRequest';

/**
 * useForm's handler function type
 */
export type FormHookHandler<AG extends AlovaGenerics, F, Args extends any[] = any[]> = (
  form: F,
  ...args: Args
) => Method<AG>;

/**
 * the handler which loads the initial form data(like remote echo data), it supports sync and async function.
 * a Method instance can also be returned, its response will be used as form data.
 * when `initialForm` is set to it, the form data type is its return type.
 */
export type FormInitialHandler<F> = () => F | Promise<F>;

/**
 * initial form data configuration with fallback value and loader.
 */
export interface FormInitialConfig<F> {
  /**
   * the fallback form data, it's set to form before `handle` returns and used when reset.
   * @default {}
   */
  value?: F;

  /**
   * load the initial form data(like remote echo data), its return value will overwrite the form data.
   * when `initialForm` is set to it, the form data type is its return type.
   */
  handle: FormInitialHandler<F>;
}

/**
 * the resolved form data type of `initialForm`
 * 1. when `initialForm` is a sync/async function, it's the function's return type.
 * 2. when `initialForm` is a `{value, handle}` object, it's the `handle` function's return type.
 * 3. otherwise, it's the `initialForm` type itself.
 * the data loaded by function/handle is partial because the form is empty before it responds.
 */
export type ResolvedForm<InitialForm> = InitialForm extends (...args: any[]) => infer R
  ? Partial<Awaited<R>>
  : InitialForm extends { handle: (...args: any[]) => infer R }
    ? Partial<Awaited<R>>
    : InitialForm;

/**
 * the status of form
 * 1. `''`: default status.
 * 2. `'loading'`: loading the initial form data with the function/handle of `initialForm`.
 * 3. `'submitting'`: the form is submitting.
 */
export type FormStatus = '' | 'loading' | 'submitting';

/**
 * useForm configuration
 */
export interface StoreDetailConfig {
  /**
   * Whether to enable persistent data
   */
  enable: boolean;

  /**
   * Serializer collection, used to customize certain data that cannot be converted directly when converted to serialization
   * The key of the collection is serialized as its name. When deserializing, the value of the corresponding name will be passed into the backward function.
   * Therefore, when serializing in forward, it is necessary to determine whether it is the specified data and return the converted data, otherwise it will return undefined or not return
   * In backward, it can be identified by name, so you only need to deserialize it directly.
   * Built-in serializer:
   * 1. Date serializer is used to convert dates
   * 2. The regexp serializer is used to convert regular expressions
   *
   * >>> You can override the built-in serializer by setting a serializer with the same name
   */
  serializers?: Record<string | number, DataSerializer>;
}

/**
 * custom draft store config, take over the saving and restoring of form draft.
 */
export interface DraftStoreConfig<FormData> {
  /**
   * save the current form data, it's called when form data changed.
   */
  save(form: FormData): void | Promise<void>;

  /**
   * restore the draft form data, return undefined when no draft exists.
   * it is called after the `initialForm` handle is resolved, so the draft data will overwrite the loaded data.
   */
  restore(): FormData | null | undefined | Promise<FormData | null | undefined>;

  /**
   * debounce time(ms) of `save` calls
   * @default 500
   */
  debounce?: number;
}
export type FormHookConfig<AG extends AlovaGenerics, FormData, Args extends any[]> = {
  /**
   * Initial form data, it supports the following values:
   * 1. form data object, it will be set to form synchronously.
   * 2. a sync/async function which returns form data, it will be called and its return value will be set to form,
   *    the form data type is its return type.
   * 3. an object contains `value` and `handle`, `value` is the fallback form data which is set to form first,
   *    then `handle` is called and its return value overwrites the form data,
   *    the form data type is the `handle` function's return type.
   */
  initialForm?: FormData | FormInitialHandler<FormData> | FormInitialConfig<FormData>;

  /**
   * form id, data data with the same id is the same reference, and can be used to share the same form data in multi-page forms.
   * Single-page forms do not need to specify an id
   */
  id?: string | number;

  /**
   * Whether to persist data. If set to true, uncommitted data will be persisted in real time.
   * Set to `DraftStoreConfig` to take over the saving and restoring of draft data.
   * @default false
   */
  store?: boolean | StoreDetailConfig | DraftStoreConfig<FormData>;

  /**
   * Reset data after submission
   *
   * Please use `resetAfterSubmit` instead.
   * @deprecated
   * @default false
   */
  resetAfterSubmiting?: boolean;

  /**
   * Reset data after submission
   * @default false
   */
  resetAfterSubmit?: boolean;
} & RequestHookConfig<AG, Args>;

export type RestoreHandler = () => void;
/**
 * useForm return value
 */
export interface FormExposure<AG extends AlovaGenerics, F, Args extends any[] = any[]>
  extends UseHookExposure<AG, Args, FormExposure<AG, F, Args>> {
  /**
   * form data
   */
  form: ExportedState<F, AG['StatesExport']>;

  /**
   * request loading status
   *
   * Please use `status` instead, it's more detailed.
   * @deprecated
   */
  loading: ExportedState<boolean, AG['StatesExport']>;

  /**
   * the status of form.
   * it's `''` in default, `'loading'` when loading the initial form data with the function/handle of `initialForm`,
   * and `'submitting'` when the form is submitting.
   */
  status: ExportedState<FormStatus, AG['StatesExport']>;

  /**
   * Persistent data recovery event binding, triggered after data recovery
   */
  onRestore(handler: RestoreHandler): this;

  /**
   * Update form data, which can be passed in
   * @param newForm new form data
   */
  updateForm(newForm: Partial<F> | ((oldForm: F) => F)): void;

  /**
   * Reset to the static initial form data(`initialForm` itself, or `value` in `{ value, handle }`),
   * even when it is undefined. Clear persistent data at the same time.
   */
  reset(): void;
}

/**
 * useForm
 * Form submission hook, draft function, and data synchronization function for multi-page forms
 *
 * Applicable scenarios:
 * 1. Single form/multiple form submission, draft data persistence, data update and reset
 * 2. Conditional search input items can persist search conditions and send form data immediately
 *
 * @param handler method gets the function, you only need to pass the id when getting the synchronized data
 * @param config Configuration parameters
 * @return useForm related data and operation functions
 */
export declare function useForm<
  AG extends AlovaGenerics,
  InitialForm extends FormInitialHandler<any> | FormInitialConfig<any>,
  Args extends any[] = any[]
>(
  handler: FormHookHandler<AG, ResolvedForm<InitialForm>, Args>,
  config: Omit<FormHookConfig<AG, ResolvedForm<InitialForm>, Args>, 'initialForm'> & {
    initialForm: InitialForm;
  }
): FormExposure<AG, ResolvedForm<InitialForm>, Args>;
export declare function useForm<
  AG extends AlovaGenerics,
  FormData extends Record<string | symbol, any>,
  Args extends any[] = any[]
>(
  handler: FormHookHandler<AG, FormData, Args>,
  config?: FormHookConfig<AG, FormData, Args>
): FormExposure<AG, FormData, Args>;
