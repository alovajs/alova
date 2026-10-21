import { AlovaEventBase } from '@/event';
import { getHandlerMethod, statesHookHelper, throwFn, useCallback } from '@/util/helper';
import {
  $self,
  AlovaError,
  JSONParse,
  JSONStringify,
  UsePromiseExposure,
  buildCompletedURL,
  cloneMethod,
  createAssert,
  createEventManager,
  falseValue,
  getConfig,
  getOptions,
  isFn,
  isPlainObject,
  isSpecialRequestBody,
  isString,
  newInstance,
  noop,
  promiseFinally,
  promiseReject,
  promiseResolve,
  promiseThen,
  trueValue,
  undefinedValue,
  usePromise
} from '@alova/shared';
import {
  AlovaGenerics,
  Method,
  RespondedHandler,
  RespondedHandlerRecord,
  ResponseCompleteHandler,
  ResponseErrorHandler,
  hitCacheBySource,
  promiseStatesHook
} from 'alova';
import { AlovaMethodHandler, SSEHookConfig } from '~/typings/clienthook';
import EventSourceFetch from './EventSourceFetch';
import { AlovaSSEErrorEvent, AlovaSSEEvent, AlovaSSEMessageEvent, EventSourceFetchEvent } from './event';

const SSEOpenEventKey = Symbol('SSEOpen');
const SSEMessageEventKey = Symbol('SSEMessage');
const SSEErrorEventKey = Symbol('SSEError');
export const enum SSEHookReadyState {
  CONNECTING = 0,
  OPEN = 1,
  CLOSED = 2
}

export type SSEEvents<Data, AG extends AlovaGenerics, Args extends any[]> = {
  [SSEOpenEventKey]: AlovaSSEEvent<AG, Args>;
  [SSEMessageEventKey]: AlovaSSEMessageEvent<Data, AG, Args>;
  [SSEErrorEventKey]: AlovaSSEErrorEvent<AG, Args>;
};

type AnySSEEventType<Data, AG extends AlovaGenerics, Args extends any[]> = AlovaSSEMessageEvent<Data, AG, Args> &
  AlovaSSEErrorEvent<AG, Args> &
  AlovaSSEEvent<AG, Args>;

const errorPrefix = 'useSSE';
const assert: ReturnType<typeof createAssert> = createAssert(errorPrefix);
const enum MessageType {
  Open = 'open',
  Error = 'error',
  Message = 'message',
  Close = 'close'
}

const useSSE = <Data = any, AG extends AlovaGenerics = AlovaGenerics, Args extends any[] = any[]>(
  handler: Method<AG> | AlovaMethodHandler<AG, Args>,
  config: SSEHookConfig = {}
) => {
  const {
    initialData,
    withCredentials,
    interceptByGlobalResponded = trueValue,
    /** abortLast = trueValue, */
    immediate = falseValue,
    responseType = 'text',
    reconnectionTime = null,
    ...fetchOptions
  } = config;
  // ! Temporarily does not support specifying abortLast
  const abortLast = trueValue;
  const { create, computed, ref, onMounted, onUnmounted, objectify, exposeProvider, memorize, effectEvent } =
    statesHookHelper<AG>(promiseStatesHook());

  const usingArgs = ref<[...Args, ...any[]]>([] as any);
  const eventSource = ref<EventSourceFetch | undefined>(undefinedValue);
  const sendPromiseObject = ref<UsePromiseExposure<void> | undefined>(undefinedValue);

  const data = create(initialData as Data, 'data');
  const readyState = create(SSEHookReadyState.CLOSED, 'readyState');
  // `loading` is derived from `readyState`: it's false only when closed,
  // and true while connecting or open.
  const loading = computed(() => readyState.v !== SSEHookReadyState.CLOSED, [readyState], 'loading');
  const exposedEventSource = create(undefinedValue as EventSourceFetch | undefined, 'eventSource');

  let methodInstance = getHandlerMethod(handler);

  let responseUnified: RespondedHandler<AG> | RespondedHandlerRecord<AG> | undefined;

  // Keep the eventManager stable across renders (via `ref`) so the memorized SSE
  // event handlers (esOpen/esMessage/esError) and the onOpen/onMessage/onError
  // binders always operate on the same instance. Otherwise esOpen (captured once
  // by `memorize`/`useCallback`) would emit on the first render's eventManager,
  // while `effectEvent` keeps re-subscribing handlers onto a freshly-created one.
  const eventManager = ref(createEventManager<SSEEvents<Data, AG, Args>>()).current;
  // UseCallback object that stores custom events, where key is eventName
  const customEventMap = ref(new Map<string, ReturnType<typeof useCallback>>());
  const onOpen = (handler: (event: AlovaSSEEvent<AG, Args>) => void) => {
    // Auto-unbind on the calling component's unmount (#834/#846).
    effectEvent(() => eventManager.on(SSEOpenEventKey, handler));
  };
  const onMessage = (handler: <Data>(event: AlovaSSEMessageEvent<Data, AG, Args>) => void) => {
    // Auto-unbind on the calling component's unmount (#834/#846).
    effectEvent(() => eventManager.on(SSEMessageEventKey, handler));
  };
  const onError = (handler: (event: AlovaSSEErrorEvent<AG, Args>) => void) => {
    // Auto-unbind on the calling component's unmount (#834/#846).
    effectEvent(() => eventManager.on(SSEErrorEventKey, handler));
  };

  const responseSuccessHandler = ref<RespondedHandler<AG>>($self);
  const responseErrorHandler = ref<ResponseErrorHandler<AG>>(throwFn);
  const responseCompleteHandler = ref<ResponseCompleteHandler<AG>>(noop);

  /**
   * Set up a response interceptor, which needs to be called after each send
   */
  const setResponseHandler = (instance: Method) => {
    // responded removed since 3.0
    const { responded } = getOptions(instance);
    responseUnified = responded;

    if (isFn(responseUnified)) {
      responseSuccessHandler.current = responseUnified;
    } else if (responseUnified && isPlainObject(responseUnified)) {
      const { onSuccess: successHandler, onError: errorHandler, onComplete: completeHandler } = responseUnified;
      responseSuccessHandler.current = isFn(successHandler) ? successHandler : responseSuccessHandler.current;
      responseErrorHandler.current = isFn(errorHandler) ? errorHandler : responseErrorHandler.current;
      responseCompleteHandler.current = isFn(completeHandler) ? completeHandler : responseCompleteHandler.current;
    }
  };

  /**
   * Process response tasks and do not cache data on failure
   * @param handlerReturns Data returned by the interceptor
   * @returns Processed response
   */
  const handleResponseTask = async (handlerReturns: any) => {
    const { headers, transform: transformFn = $self } = getConfig(methodInstance);

    const returnsData = await handlerReturns;
    const transformedData = await transformFn(returnsData, (headers || {}) as AG['ResponseHeader']);

    data.v = transformedData as any;

    // invalidate cache
    hitCacheBySource(methodInstance);

    return transformedData;
  };

  /**
   * Create AlovaSSEHook event
   * For specific data processing procedures, please refer to the following link
   * @link https://alova.js.org/zh-CN/tutorial/combine-framework/response
   */
  const createSSEEvent = async (eventFrom: string, dataOrError?: any) => {
    assert(eventSource.current, 'EventSource is not initialized');
    const es = eventSource.current;

    const baseEvent = newInstance(
      AlovaSSEEvent<AG, Args>,
      AlovaEventBase.spawn<AG, Args>(methodInstance, usingArgs.current),
      es
    );

    if (eventFrom === MessageType.Open) {
      return baseEvent;
    }

    const globalSuccess = interceptByGlobalResponded ? responseSuccessHandler.current : $self;
    const globalError = interceptByGlobalResponded ? responseErrorHandler.current : throwFn;
    const globalFinally = interceptByGlobalResponded ? responseCompleteHandler.current : noop;

    const isStringData = isString(dataOrError);
    if (responseType === 'json' && isStringData) {
      try {
        dataOrError = JSONParse(dataOrError);
      } catch (error: any) {
        throw newInstance(AlovaError, errorPrefix, error.message);
      }
    }

    const p = promiseFinally(
      promiseThen(
        isStringData ? promiseResolve(dataOrError) : promiseReject(dataOrError),
        res => handleResponseTask(globalSuccess(res, methodInstance)),
        error => handleResponseTask(globalError(error, methodInstance))
      ),
      () => {
        globalFinally(methodInstance);
      }
    );

    // Regardless, the Promise object returned by the function must be fulfilled
    return promiseThen(
      p,
      // Get processed data (data after transform)
      res => newInstance(AlovaSSEMessageEvent<Data, AG, Args>, baseEvent, res),
      // There is an error
      error => new AlovaSSEErrorEvent(baseEvent, error)
    );
  };

  /**
   * Select the required trigger function based on the event. If the event has no errors, the callback function passed in is triggered.
   * @param callback Callback function triggered when there is no error
   */
  const sendSSEEvent =
    (callback: (event: AnySSEEventType<Data, AG, Args>) => any) => (event: AnySSEEventType<Data, AG, Args>) => {
      if (event.error === undefinedValue) {
        return callback(event);
      }
      return eventManager.emit(SSEErrorEventKey, event);
    };

  // * MARK: Event handling of EventSource

  const onCustomEvent = <T = AG['Responded']>(
    eventName: string,
    callbackHandler: (event: AlovaSSEMessageEvent<T, AG, Args>) => void
  ) => {
    const currentMap = customEventMap.current;
    if (!currentMap.has(eventName)) {
      const useCallbackObject = useCallback<(event: AlovaSSEEvent<AG, Args>) => void>(callbacks => {
        if (callbacks.length === 0) {
          eventSource.current?.removeEventListener(eventName, useCallbackObject[1] as any);
          customEventMap.current.delete(eventName);
        }
      });

      const trigger = useCallbackObject[1];
      currentMap.set(eventName, useCallbackObject);
      eventSource.current?.addEventListener(eventName, event => {
        promiseThen(createSSEEvent(eventName, event.data), sendSSEEvent(trigger) as any);
      });
    }

    const [onEvent] = currentMap.get(eventName)!;
    return onEvent(callbackHandler);
  };
  /**
   * Cancel the registration of custom events in useCallback
   */
  const offCustomEvent = () => {
    customEventMap.current.forEach(([_1, _2, offTrigger]) => {
      offTrigger();
    });
  };

  const esOpen = memorize(() => {
    // resolve the promise returned when using send()
    readyState.v = SSEHookReadyState.OPEN;
    promiseThen(createSSEEvent(MessageType.Open), event => eventManager.emit(SSEOpenEventKey, event));
    // ! Must be resolved after calling onOpen
    sendPromiseObject.current?.resolve();
  });

  const esError = memorize((event: EventSourceFetchEvent) => {
    readyState.v = SSEHookReadyState.CLOSED;
    promiseThen(
      createSSEEvent(MessageType.Error, event.error || newInstance(Error, 'SSE Error')),
      sendSSEEvent(event => eventManager.emit(SSEMessageEventKey, event)) as any
    );
    sendPromiseObject.current?.resolve();
  });

  const esMessage = memorize((event: EventSourceFetchEvent) => {
    promiseThen(
      createSSEEvent(MessageType.Message, event.data),
      sendSSEEvent(event => eventManager.emit(SSEMessageEventKey, event)) as any
    );
  });

  /**
   * Close the registration of the current eventSource
   */
  const close = () => {
    const es = eventSource.current;
    if (!es) {
      return;
    }

    if (sendPromiseObject.current) {
      // If the promise is still there when close
      sendPromiseObject.current.resolve();
    }

    // * MARK: Unbinding event handling
    es.close();
    es.removeEventListener(MessageType.Open, esOpen);
    es.removeEventListener(MessageType.Error, esError);
    es.removeEventListener(MessageType.Message, esMessage);
    es.removeEventListener(MessageType.Close, close);
    readyState.v = SSEHookReadyState.CLOSED;
    // After eventSource is closed, unregister all custom events
    // Otherwise it may cause memory leaks
    customEventMap.current.forEach(([_, eventTrigger], eventName) => {
      es.removeEventListener(eventName, eventTrigger);
    });
  };

  /**
   * Send request and initialize eventSource
   */
  const connect = (...args: [...Args, ...any[]]) => {
    let es = eventSource.current;
    let promiseObj = sendPromiseObject.current;
    if (es && abortLast) {
      // When abortLast === true, close the previous connection and re-establish it
      close();
    }

    // Set the promise object used by the send function
    if (!promiseObj) {
      promiseObj = sendPromiseObject.current = usePromise();
      // Clear the promise object after open
      promiseObj &&
        promiseFinally(promiseObj.promise, () => {
          promiseObj = undefinedValue;
        });
    }

    usingArgs.current = args;
    methodInstance = getHandlerMethod(handler, args);
    // Set up response interceptor
    setResponseHandler(methodInstance);

    // Mark as connecting immediately so the state reflects the in-flight request even while `beforeRequest` resolves.
    readyState.v = SSEHookReadyState.CONNECTING;

    // Call the global `beforeRequest` hook so that unified request handling (e.g. adding auth headers/params)
    // also applies to SSE. This is consistent with the behavior in `sendRequest`.
    // The method is cloned first so that any modifications made in `beforeRequest` apply to this connection
    // without mutating the original instance (which may be reused across connects).
    const { beforeRequest = noop } = getOptions(methodInstance);
    const clonedMethod = cloneMethod(methodInstance, Method);
    const beforeRequestPromise = promiseThen(promiseResolve(), () => beforeRequest(clonedMethod));
    return promiseThen(beforeRequestPromise, () => {
      // Use the (possibly modified) clone for the actual connection.
      methodInstance = clonedMethod;
      const { params, headers } = getConfig(methodInstance);
      const { baseURL, url, data, type } = methodInstance;
      const fullURL = buildCompletedURL(baseURL, url, params);

      // Establish connection
      const isBodyData = (data: any): data is BodyInit => isString(data) || isSpecialRequestBody(data);
      const esInstance = newInstance(useSSE.EventSource, fullURL, reconnectionTime, {
        credentials: withCredentials ? 'include' : 'same-origin',
        method: type || 'GET',
        headers,
        body: isBodyData(data) ? data : JSONStringify(data),
        ...fetchOptions
      }) as EventSourceFetch;
      es = esInstance;
      eventSource.current = esInstance;
      exposedEventSource.v = esInstance;

      // * MARK: Register to handle events
      // Register to handle event open error message
      esInstance.addEventListener(MessageType.Open, esOpen);
      esInstance.addEventListener(MessageType.Error, esError);
      esInstance.addEventListener(MessageType.Message, esMessage);
      esInstance.addEventListener(MessageType.Close, close);

      // and custom events
      // If the on listener is used before connect (send), there will already be events in customEventMap.
      customEventMap.current.forEach(([_, eventTrigger], eventName) => {
        es?.addEventListener(eventName, event => {
          promiseThen(createSSEEvent(eventName, event.data), sendSSEEvent(eventTrigger) as any);
        });
      });

      return promiseObj!.promise;
    });
  };

  onUnmounted(() => {
    close();

    // The above use of eventSource.removeEventListener just disconnects eventSource and trigger.
    // Here is the cancellation of the event registration in the useCallback object.
    // Note: onOpen/onMessage/onError handlers are already unbound individually by their
    // own `effectEvent` cleanup, so no full `eventManager.off(...)` is needed here.
    offCustomEvent();
  });

  // * MARK: initialization action
  onMounted(() => {
    if (immediate) {
      connect(...([] as unknown as [...Args, ...any[]]));
      sendPromiseObject.current?.promise.catch(() => {});
    }
  });

  return exposeProvider({
    send: connect,
    close,
    on: onCustomEvent,
    onMessage,
    onError,
    onOpen,
    ...objectify([readyState, data, loading, exposedEventSource])
  });
};

/**
 * The EventSource implementation used by `useSSE`. It defaults to the
 * browser/node implementation (`EventSourceFetch`) but can be replaced by
 * platform adapters (e.g. `UniappEventSource` / `TaroEventSource`) so that SSE
 * works on platforms without `fetch` + `ReadableStream`.
 */
useSSE.EventSource = EventSourceFetch;

export default useSSE;
export { useSSE };
