import useRequest from '@/hooks/core/useRequest';
import { statesHookHelper } from '@/util/helper';
import createSerializerPerformer from '@/util/serializer';
import {
  $self,
  createEventManager,
  debounce,
  falseValue,
  getContext,
  getMethodInternalKey,
  instanceOf,
  isArray,
  isFn,
  isPlainObject,
  noop,
  sloughConfig,
  trueValue,
  undefinedValue,
  walkObject
} from '@alova/shared';
import { AlovaGenerics, AlovaGlobalCacheAdapter, Method, promiseStatesHook } from 'alova';
import {
  DraftStoreConfig,
  FormExposure,
  FormHookConfig,
  FormHookHandler,
  FormInitialConfig,
  FormInitialHandler,
  FormStatus,
  RestoreHandler,
  StoreDetailConfig
} from '~/typings/clienthook';

/** values of the exposed `status` state */
enum FormStatusValue {
  Idle = '',
  Loading = 'loading',
  Submitting = 'submitting'
}

const RestoreEventKey = Symbol('FormRestore');
const getStoragedKey = <AG extends AlovaGenerics>(targetKey: Method<AG> | ID) =>
  `alova/form-${instanceOf(targetKey, Method) ? getMethodInternalKey(targetKey) : targetKey}`;
type ID = NonNullable<FormHookConfig<AlovaGenerics, any, any[]>['id']>;

const sharedEventManager = createEventManager<{ [x: string]: FormData }>();
const sharedStates: Record<
  ID,
  {
    form: any;
    l2Cache?: AlovaGlobalCacheAdapter;
    config: FormHookConfig<any, any, any>;
  }
> = {};
const cloneFormData = <T>(form: T): T => {
  const shallowClone = (value: any) => (isArray(value) ? [...value] : isPlainObject(value) ? { ...value } : value);
  return walkObject(shallowClone(form), shallowClone);
};

export default <AG extends AlovaGenerics, FormData extends Record<string | symbol, any>, Args extends any[] = any[]>(
  handler: FormHookHandler<AG, FormData, Args>,
  config: FormHookConfig<AG, FormData, Args> = {}
): FormExposure<AG, FormData, Args> => {
  const { id: originalId } = config;
  const sharedState = originalId ? sharedStates[originalId] : undefinedValue;
  const {
    id,
    initialForm,
    store,
    resetAfterSubmiting,
    resetAfterSubmit,
    immediate = falseValue,
    middleware
  } = sharedState?.config || config;
  const shouldResetAfterSubmit = resetAfterSubmit ?? resetAfterSubmiting;
  let { memorize } = promiseStatesHook();
  memorize ??= $self;
  const {
    create,
    ref,
    onMounted,
    onUnmounted,
    watch,
    objectify,
    exposeProvider,
    __referingObj: referingObject
  } = statesHookHelper(promiseStatesHook());

  // `store` with `save`/`restore` means the draft is fully controlled by user.
  const customStore =
    isPlainObject(store) &&
    isFn((store as DraftStoreConfig<FormData>).save) &&
    isFn((store as DraftStoreConfig<FormData>).restore)
      ? (store as DraftStoreConfig<FormData>)
      : undefinedValue;
  const isStoreObject = isPlainObject(store) && !customStore;
  const enableStore = customStore ? trueValue : isStoreObject ? (store as StoreDetailConfig).enable : store;
  const saveDraft = ref(customStore ? debounce(customStore.save.bind(customStore), customStore.debounce ?? 500) : noop);

  // 1. `initialForm` as function: form data is loaded by it.
  // 2. `initialForm` as `{ value, handle }`: `value` is set first, then `handle` result overwrites it.
  // 3. `initialForm` as form data object: it's the static initial form data.
  const initialFormConfig =
    isPlainObject(initialForm) && isFn((initialForm as FormInitialConfig<FormData>).handle)
      ? (initialForm as FormInitialConfig<FormData>)
      : undefinedValue;
  const initialFormLoader = isFn(initialForm)
    ? (initialForm as FormInitialHandler<FormData>)
    : initialFormConfig?.handle;
  const staticInitialForm = initialFormLoader
    ? ((initialFormConfig?.value ?? {}) as FormData)
    : (initialForm as FormData | undefined);

  const form = create(cloneFormData(sharedState?.form ?? staticInitialForm), 'form');
  const status = create<FormStatus, 'status'>(FormStatusValue.Idle, 'status');
  const methodHandler = handler;
  const eventManager = createEventManager<{
    [RestoreEventKey]: void;
  }>();

  // Only get the method instance once to keep the storage key stable across renders in react.
  const initialMethod = ref(undefinedValue as Method | undefined);
  let storageContext = sharedState?.l2Cache;
  if (enableStore && !customStore && !sharedState?.l2Cache) {
    if (!initialMethod.current) {
      initialMethod.current = sloughConfig(methodHandler, [form.v]);
    }
    storageContext = getContext(initialMethod.current).l2Cache;
  }
  const storagedKey = getStoragedKey(id || initialMethod.current || '');
  const reseting = ref(falseValue);
  const serializerPerformer = ref(
    createSerializerPerformer(isStoreObject ? (store as StoreDetailConfig).serializers : undefinedValue)
  );
  if (id && !sharedStates[id]) {
    sharedStates[id] = {
      form: form.v,
      l2Cache: storageContext,
      config
    };
  }

  const originalHookProvider = useRequest((...args: Args) => methodHandler(form.v as FormData, ...args), {
    ...config,
    __referingObj: referingObject,
    // Middleware function, also supports subscriber middleware
    middleware: middleware
      ? (ctx, next) =>
          middleware(
            {
              ...ctx,
              // eslint-disable-next-line
              delegatingActions: { updateForm, reset }
            } as any,
            next
          )
      : undefinedValue,
    // When there is a shared state, it has been initialized before, so no automatic request again.
    // When the initial form data needs to be loaded, the request is sent after it is loaded.
    immediate: enableStore || sharedState || initialFormLoader ? falseValue : immediate
  });

  /**
   * Reset form data
   */
  const reset = () => {
    const clonedFormData = cloneFormData(staticInitialForm);
    if (form.v !== clonedFormData) {
      reseting.current = trueValue;
    }
    form.v = clonedFormData;
    enableStore && storageContext?.remove(storagedKey);
  };

  /**
   * Update form data
   * @param newForm new form data
   */
  const updateForm = (newForm: Partial<FormData> | ((oldForm: FormData) => FormData)) => {
    form.v = {
      ...form.v,
      ...newForm
    } as FormData;
  };

  const hookProvider = exposeProvider({
    // The first parameter is fixed to form data
    ...originalHookProvider,
    ...objectify([form, status]),
    updateForm,
    reset,

    // Persistent data recovery event binding
    onRestore(handler: RestoreHandler) {
      eventManager.on(RestoreEventKey, handler);
    }
  });

  const sharedOffHandler = ref(noop);
  const { send, onSuccess } = hookProvider;

  // Keep `status` in sync with the request loading state.
  const loadingState = hookProvider.__proxyState('loading');
  loadingState.v && (status.v = FormStatusValue.Submitting);
  watch([loadingState], () => {
    status.v = loadingState.v
      ? FormStatusValue.Submitting
      : status.v === FormStatusValue.Submitting
        ? FormStatusValue.Idle
        : status.v;
  });

  onMounted(() => {
    if (id) {
      // sync form data from other compoent when previous form component is keep-alive.
      sharedOffHandler.current = sharedEventManager.on(id, formData => {
        form.v = formData;
      });
    }

    // don't return a promise to onMounted(react's useEffect doesn't allow it).
    (async () => {
      if (initialFormLoader && !sharedState) {
        status.v = FormStatusValue.Loading;
        try {
          // await both sync and async loader
          const loadedForm = await initialFormLoader();
          // don't persist the loaded data as draft, otherwise it will overwrite the stored draft before restore.
          reseting.current = trueValue;
          form.v = loadedForm;
        } finally {
          status.v === FormStatusValue.Loading && (status.v = FormStatusValue.Idle);
        }
      }

      if (enableStore && !sharedState) {
        // draft data is restored after the handle data so that it wins.
        const storagedForm = customStore
          ? await customStore.restore()
          : storageContext
            ? serializerPerformer.current.deserialize(storageContext.get(storagedKey))
            : undefinedValue;
        if (storagedForm) {
          form.v = { ...(form.v as any), ...storagedForm } as FormData;
          eventManager.emit(RestoreEventKey, undefinedValue);
        }
      }

      // Send request immediately after the initial form data and draft data are applied.
      immediate && !sharedState && (enableStore || initialFormLoader) && send(...([] as unknown as [...Args, any[]]));
    })();
  });

  // Monitor changes and store them synchronously. If it is triggered by reset, no further serialization is required.
  watch([form], () => {
    if (id) {
      // sync form data to other component
      sharedEventManager.emit(id, form.v);
      if (sharedStates[id]) {
        sharedStates[id].form = form.v;
      }
    }
    if (reseting.current || !enableStore) {
      reseting.current = falseValue;
      return;
    }
    if (customStore) {
      saveDraft.current(form.v);
    } else {
      storageContext?.set(storagedKey, serializerPerformer.current.serialize(form.v));
    }
  });
  onUnmounted(() => {
    sharedOffHandler.current();
  });
  // If data needs to be cleared after submission, call reset
  onSuccess(() => {
    shouldResetAfterSubmit && reset();
  });

  return hookProvider;
};
