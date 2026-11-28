import { accessAction, actionDelegationMiddleware, useForm } from '@/index';
import VueHook from '@/statesHook/vue';
import { getMethodInternalKey } from '@alova/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/vue';
import { AlovaGenerics, Method, createAlova } from 'alova';
import { delay, untilCbCalled } from 'root/testUtils';
import { mockRequestAdapter } from '~/test/mockData';
import { FormHookConfig } from '~/typings/clienthook';
import FormComponent from './components/form.vue';

type ID = NonNullable<FormHookConfig<AlovaGenerics, any, any[]>['id']>;
const getStoragedKey = <AG extends AlovaGenerics>(targetKey: Method<AG> | ID) =>
  `alova/form-${targetKey instanceof Method ? getMethodInternalKey(targetKey) : targetKey}`;
const alovaInst = createAlova({
  baseURL: 'http://localhost:8080',
  statesHook: VueHook,
  requestAdapter: mockRequestAdapter,
  cacheLogger: false
});
// an alova instance whose request takes 100ms, it's used to observe the in-flight status.
const slowAlovaInst = createAlova({
  baseURL: 'http://localhost:8080',
  statesHook: VueHook,
  requestAdapter: () => ({
    response: () =>
      new Promise<any>(resolve => {
        setTimeout(() => resolve({ code: 200, data: 'ok' }), 100);
      }),
    headers: () => Promise.resolve({}),
    abort: () => {}
  }),
  cacheLogger: false
});
describe('vue => useForm', () => {
  test('should default not request immediately', async () => {
    const poster = vi.fn((data: any) => alovaInst.Post('/saveData', data));
    const { form, send, loading, updateForm } = useForm(poster);
    expect(form.value).toBeUndefined();
    expect(loading.value).toBeFalsy();
    updateForm({ name: 'Ming' });
    updateForm({ age: '18' });

    const newForm = {
      name: 'Ming',
      age: '18'
    };
    expect(form.value).toStrictEqual(newForm);
    expect(poster).not.toHaveBeenCalled();
    const res = await send(form.value);
    expect(res).toStrictEqual({
      code: 200,
      data: newForm
    });
    // Form data is not reset after submission
    expect(form.value).toStrictEqual(newForm);
    expect(poster).toHaveBeenCalledTimes(1);
  });

  test('should get the initial form and send request immediately', async () => {
    const poster = (form: any) => alovaInst.Post('/saveData', form);
    const newForm = {
      name: 'Ming',
      age: '18'
    };
    const {
      form: form1,
      loading: loading1,
      data: data1,
      onSuccess: onSuccess1
    } = useForm(poster, {
      initialForm: newForm,
      immediate: true
    });
    expect(form1.value).toStrictEqual(newForm);
    expect(loading1.value).toBeTruthy();

    const { data: dataRaw1 } = await untilCbCalled(onSuccess1);
    // Form data is not reset after submission
    expect(dataRaw1).toStrictEqual({
      code: 200,
      data: newForm
    });
    expect(data1.value).toStrictEqual({
      code: 200,
      data: newForm
    });

    const {
      form: form2,
      loading: loading2,
      data: data2,
      onSuccess: onSuccess2
    } = useForm(poster, {
      initialForm: newForm,
      immediate: true,
      store: true
    });
    expect(form2.value).toStrictEqual(newForm);
    expect(loading2.value).toBeFalsy(); // Request only after data recovery

    const { data: dataRaw2 } = await untilCbCalled(onSuccess2);
    // Form data is not reset after submission
    expect(dataRaw2).toStrictEqual({
      code: 200,
      data: newForm
    });
    expect(data2.value).toStrictEqual({
      code: 200,
      data: newForm
    });
  });

  test('should restore data first and request immediately', async () => {
    const poster = (form: any) => alovaInst.Post('/saveData', form);
    const initialForm = {
      name: '',
      age: ''
    };
    const storagedForm = {
      name: 'Ming',
      age: '20'
    };

    // Store data in advance and simulate refresh to restore persistent data
    const methodStorageKey = getStoragedKey(poster(initialForm));
    alovaInst.l2Cache.set(methodStorageKey, storagedForm);

    const { form, onSuccess } = useForm(poster, {
      initialForm,
      immediate: true,
      store: true
    });

    const { data } = await untilCbCalled(onSuccess);
    // Form data is not reset after submission
    expect(data).toStrictEqual({
      code: 200,
      data: form.value
    });
  });

  test('should reset form data when set resetAfterSubmiting to true', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const { form, loading, send } = useForm(poster, {
      initialForm,
      resetAfterSubmiting: true
    });

    expect(form.value).toStrictEqual(initialForm);
    expect(loading.value).toBeFalsy();

    // Update form data
    form.value.name = 'Ming';
    form.value.age = '18';

    await send(form.value);
    // Data will be reset after form data is submitted
    expect(form.value).toStrictEqual(initialForm);
  });

  test('should persist form data when set store to true', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?d=1', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const { form, send, onRestore } = useForm(poster, {
      initialForm,
      store: true,
      resetAfterSubmiting: true
    });
    const restoreMockHandler = vi.fn();
    onRestore(restoreMockHandler);

    await delay(100);
    expect(restoreMockHandler).not.toHaveBeenCalled(); // No cache will not trigger on restore

    // The Storage key will be generated synchronously when the use form is called.
    const methodStorageKey = getStoragedKey(poster(initialForm));
    const getStoragedForm = () => alovaInst.l2Cache.get(methodStorageKey);

    // Update form data and validate persistent data
    form.value.name = 'Ming';
    await delay(100);
    expect(await getStoragedForm()).toStrictEqual({
      name: 'Ming',
      age: ''
    });
    form.value.age = '18';
    await delay(100);
    expect(getStoragedForm()).toStrictEqual({
      name: 'Ming',
      age: '18'
    });

    await send(form.value);
    // Data will be reset after form data is submitted
    expect(form.value).toStrictEqual(initialForm);
    expect(getStoragedForm()).toBeNull();
  });

  test('should send request after persistent data is restored', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?d=2', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const storagedForm = {
      name: 'Hong',
      age: '22'
    };
    // Store data in advance and simulate refresh to restore persistent data
    const methodStorageKey = getStoragedKey(poster(initialForm));
    alovaInst.l2Cache.set(methodStorageKey, storagedForm);

    render(FormComponent, {
      props: {
        handler: poster,
        config: {
          store: true,
          resetAfterSubmiting: true,
          immediate: true
        }
      }
    });

    expect(screen.getByRole('form')).toHaveTextContent(JSON.stringify(initialForm)); // Before cache recovery
    await screen.findByText('isRestore_1');
    expect(screen.getByRole('form')).toHaveTextContent(JSON.stringify(storagedForm)); // After cache recovery

    // Requests will not be sent until the cache is restored.
    await screen.findByText('isSuccess_1');
    expect(screen.getByRole('form')).toHaveTextContent(JSON.stringify(initialForm)); // Reset after successful request

    // When there is cached data and immediate is set to true, submission will be initiated after the data is restored.
    expect(screen.getByRole('data')).toHaveTextContent(
      JSON.stringify({
        code: 200,
        data: storagedForm
      })
    );
  });

  test('should reset when call function reset manually', () => {
    const poster = (data: any) => alovaInst.Post('/saveData', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const newForm = {
      name: 'Hong',
      age: '22'
    };
    const { form, reset, updateForm } = useForm(poster, {
      initialForm
    });

    updateForm(newForm);
    expect(form.value).toStrictEqual(newForm);

    reset();
    expect(form.value).toStrictEqual(initialForm);
  });

  test('should clear storaged data when call function reset manually', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData', data);
    const initialForm = {
      date: null as Date | null,
      reg: null as RegExp | null
    };
    const { form, reset } = useForm(poster, {
      initialForm,
      store: true
    });
    const methodStorageKey = getStoragedKey(poster(initialForm));
    const dateObj = new Date('2022-10-01 00:00:00');
    const dateTimestamp = dateObj.getTime();
    const regObj = /abc_([0-9])+$/;
    form.value.date = dateObj;
    form.value.reg = regObj;
    await delay(20);
    expect(form.value).toStrictEqual({
      date: dateObj,
      reg: regObj
    });
    // Serialization automatically converts date and regexp objects
    expect(alovaInst.l2Cache.get(methodStorageKey)).toStrictEqual({
      date: ['date', dateTimestamp],
      reg: ['regexp', regObj.source]
    });

    reset();
    expect(form.value).toStrictEqual(initialForm);
    await delay(20);
    expect(alovaInst.l2Cache.get(methodStorageKey)).toBeNull();
  });

  test('should remove storage form data when call function reset', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?d=3', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const storagedForm = {
      name: 'Hong',
      age: '22'
    };

    // Store data in advance and simulate refresh to restore persistent data
    const methodStorageKey = getStoragedKey(poster(initialForm));
    alovaInst.l2Cache.set(methodStorageKey, storagedForm);
    const getStoragedForm = () => alovaInst.l2Cache.get(methodStorageKey);
    expect(getStoragedForm()).toStrictEqual(storagedForm);

    render(FormComponent, {
      props: {
        handler: poster,
        config: {
          store: true
        }
      }
    });
    expect(screen.getByRole('form')).toHaveTextContent(JSON.stringify(initialForm)); // Before cache recovery
    await screen.findByText('isRestore_1');
    expect(screen.getByRole('form')).toHaveTextContent(JSON.stringify(storagedForm)); // After cache recovery

    fireEvent.click(screen.getByRole('btnReset'));
    expect(getStoragedForm()).toBeNull();
  });

  test('should reuse the shared states with id', async () => {
    const poster = vi.fn((data: any) => alovaInst.Post('/saveData?d=4', data));
    const initialForm = {
      name: '',
      age: ''
    };
    const formId = 'test_page';
    const methodStorageKey = getStoragedKey(formId);
    const getStoragedForm = () => alovaInst.l2Cache.get(methodStorageKey);

    // step 1: init form
    const { unmount } = render(FormComponent, {
      props: {
        handler: poster,
        config: {
          id: formId,
          resetAfterSubmiting: true,
          store: true
        }
      }
    });
    expect(screen.getByRole('form')).toHaveTextContent(JSON.stringify(initialForm));
    expect(poster).toHaveBeenCalledTimes(1); // get initial method instance when set store
    fireEvent.click(screen.getByRole('btnSet'));
    await delay();
    expect(getStoragedForm()).toStrictEqual({
      name: 'Hong',
      age: '22'
    });
    unmount();

    // step 2: init form with shared state
    const { form: form2, send } = useForm(poster, {
      id: formId
    });
    expect(form2.value).toStrictEqual({
      name: 'Hong',
      age: '22'
    });
    expect(poster).toHaveBeenCalledTimes(1); // will not get method instance again
    form2.value.age = '30';
    form2.value.name = 'Ming';
    await delay();
    expect(getStoragedForm()).toStrictEqual({
      name: 'Ming',
      age: '30'
    });

    await send();
    expect(poster).toHaveBeenCalledTimes(2);
    expect(poster).lastCalledWith({
      name: 'Ming',
      age: '30'
    });
    await delay();
    expect(getStoragedForm()).toBeNull();
  });

  test('should sync form data between multiple component', async () => {
    const poster = vi.fn((data: any) => alovaInst.Post('/saveData?d=4', data));
    const initialForm = {
      name: '',
      age: ''
    };
    const formId = 'test_page';
    // step 1: init form
    const { form } = useForm(poster, {
      id: formId,
      initialForm,
      resetAfterSubmiting: true
    });
    expect(poster).not.toHaveBeenCalled(); // will not get initial method instance when store is false
    form.value.name = 'Hong';
    form.value.age = '22';

    await delay(50);
    // step 2: init form with shared state
    const { form: form2, send } = useForm(poster, {
      id: formId
    });
    expect(form2.value).toStrictEqual({
      name: 'Hong',
      age: '22'
    });
    expect(poster).not.toHaveBeenCalled(); // will not get method instance too
    form2.value.age = '30';
    form2.value.name = 'Ming';
    await delay(50);

    // check the sync situation
    expect(form.value).toStrictEqual({
      name: 'Ming',
      age: '30'
    });

    await send();
    expect(poster).toHaveBeenCalledTimes(1);
    expect(poster).lastCalledWith({
      name: 'Ming',
      age: '30'
    });
    expect(form.value).toStrictEqual(initialForm);
    expect(form2.value).toStrictEqual(initialForm);
  });

  test('should access actions by middleware actionDelegation', async () => {
    const poster = (form: any) => alovaInst.Post('/saveData', form);
    const newForm = {
      name: 'Ming',
      age: '18'
    };
    const { onSuccess, onComplete } = useForm(poster, {
      initialForm: newForm,
      immediate: true,
      middleware: actionDelegationMiddleware('test_page')
    });

    const successFn = vi.fn();
    const completeFn = vi.fn();
    onSuccess(successFn);
    onComplete(completeFn);
    await untilCbCalled(onSuccess);

    accessAction('test_page', handlers => {
      expect(handlers.send).toBeInstanceOf(Function);
      expect(handlers.abort).toBeInstanceOf(Function);
      expect(handlers.updateForm).toBeInstanceOf(Function);
      expect(handlers.reset).toBeInstanceOf(Function);
      handlers.send();
    });

    await untilCbCalled(onSuccess);
    expect(successFn).toHaveBeenCalledTimes(2);
    expect(completeFn).toHaveBeenCalledTimes(2);
  });

  test('should load initial form data when initialForm is a sync function', async () => {
    const poster = vi.fn((data: any) => alovaInst.Post('/saveData', data));
    const initialFormFn = vi.fn(() => ({
      name: 'Ming',
      age: '18'
    }));
    const { form, status } = useForm(poster, {
      initialForm: initialFormFn
    });

    // the form data is empty before the initial form data is loaded
    expect(form.value).toStrictEqual({});
    expect(status.value).toBe('');

    await delay(50);
    expect(initialFormFn).toHaveBeenCalledTimes(1);
    expect(form.value).toStrictEqual({
      name: 'Ming',
      age: '18'
    });
    expect(status.value).toBe('');
  });

  test('should load initial form data asynchronously and set status to loading', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData', data);
    const loadedForm = {
      name: 'Hong',
      age: '22'
    };
    const initialFormFn = vi.fn(
      () =>
        new Promise<typeof loadedForm>(resolve => {
          setTimeout(() => resolve(loadedForm), 100);
        })
    );
    const { form, status } = useForm(poster, {
      initialForm: initialFormFn
    });
    expect(status.value).toBe('');

    // the initial form data is loading after mounted(~10ms)
    await delay(50);
    expect(status.value).toBe('loading');
    expect(form.value).toStrictEqual({});

    await delay(100);
    expect(status.value).toBe('');
    expect(form.value).toStrictEqual(loadedForm);
    expect(initialFormFn).toHaveBeenCalledTimes(1);
  });

  test('should set value to form first and overwrite it with the result of handle', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData', data);
    const value = {
      name: '',
      age: ''
    };
    const loadedForm = {
      name: 'Ming',
      age: '18'
    };
    const handle = vi.fn(() => Promise.resolve(loadedForm));
    const { form, status } = useForm(poster, {
      initialForm: { value, handle }
    });

    // the fallback value is set to form synchronously
    expect(form.value).toStrictEqual(value);
    expect(status.value).toBe('');

    await delay(50);
    expect(handle).toHaveBeenCalledTimes(1);
    expect(form.value).toStrictEqual(loadedForm);
    expect(status.value).toBe('');
  });

  test('should set status to submitting when form is submitting', async () => {
    const poster = (data: any) => slowAlovaInst.Post('/saveData', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const { form, status, send } = useForm(poster, {
      initialForm
    });
    expect(status.value).toBe('');

    const promise = send(form.value);
    // the request is sent asynchronously, wait for it to start
    await delay(20);
    expect(status.value).toBe('submitting');

    await promise;
    expect(status.value).toBe('');
  });

  test('should send request immediately after initial form data is loaded', async () => {
    const poster = vi.fn((data: any) => alovaInst.Post('/saveData?immediateLoad=1', data));
    const loadedForm = {
      name: 'Ming',
      age: '18'
    };
    const { form, data, onSuccess } = useForm(poster, {
      initialForm: () =>
        new Promise<typeof loadedForm>(resolve => {
          setTimeout(() => resolve(loadedForm), 50);
        }),
      immediate: true
    });

    // the request is not sent before the initial form data is loaded
    await delay(20);
    expect(poster).not.toHaveBeenCalled();

    const { data: dataRaw } = await untilCbCalled(onSuccess);
    expect(poster).toHaveBeenCalledTimes(1);
    expect(poster).lastCalledWith(loadedForm);
    expect(form.value).toStrictEqual(loadedForm);
    expect(dataRaw).toStrictEqual({
      code: 200,
      data: loadedForm
    });
    expect(data.value).toStrictEqual({
      code: 200,
      data: loadedForm
    });
  });

  test('should reset form data when set resetAfterSubmit to true', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?resetAfterSubmit=1', data);
    const initialForm = {
      name: '',
      age: ''
    };
    const { form, send } = useForm(poster, {
      initialForm,
      resetAfterSubmit: true
    });

    form.value.name = 'Ming';
    form.value.age = '18';

    await send(form.value);
    // Data will be reset after form data is submitted
    expect(form.value).toStrictEqual(initialForm);
  });

  test('should reset to the fallback value after submitting when initialForm contains value and handle', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?resetAfterSubmit=2', data);
    const value = {
      name: '',
      age: ''
    };
    const loadedForm = {
      name: 'Ming',
      age: '18'
    };
    const { form, send } = useForm(poster, {
      initialForm: {
        value,
        handle: () => Promise.resolve(loadedForm)
      },
      resetAfterSubmit: true
    });

    await delay(50);
    expect(form.value).toStrictEqual(loadedForm);

    await send();
    // the form data is reset to the fallback value after submission
    expect(form.value).toStrictEqual(value);
  });

  test('should reset to empty object when initialForm is a function', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?resetFn=1', data);
    const loadedForm = {
      name: 'Ming',
      age: '18'
    };
    const initialFormFn = vi.fn(() => Promise.resolve(loadedForm));
    const { form, reset } = useForm(poster, {
      initialForm: initialFormFn
    });

    await delay(50);
    expect(form.value).toStrictEqual(loadedForm);

    form.value.name = 'Hong';
    // same as `{ handle }`: the default static initial form data is `{}`
    reset();
    expect(form.value).toStrictEqual({});
    expect(initialFormFn).toHaveBeenCalledTimes(1);
  });

  test('should load form data from the method returned by initialForm', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?methodInitial=1', data);
    // Method extends Promise, so awaiting it gives the response data as form data
    const { form, status } = useForm(poster, {
      initialForm: () => alovaInst.Post('/detail2', { name: 'Ming' })
    });

    expect(form.value).toStrictEqual({});
    await delay(100);
    expect(form.value).toStrictEqual({ id: 10, name: 'Ming' });
    expect(status.value).toBe('');
  });

  test('should use empty object as fallback value when initialForm only sets handle', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?handleDefault=1', data);
    const loadedForm = {
      name: 'Ming',
      age: '18'
    };
    const { form, reset } = useForm(poster, {
      initialForm: {
        handle: async () => {
          await delay(50);
          return loadedForm;
        }
      }
    });
    // value defaults to {}
    expect(form.value).toStrictEqual({});

    // Wait for the async handle instead of relying on a fixed delay under load
    await waitFor(() => expect(form.value).toStrictEqual(loadedForm));

    form.value.name = 'Hong';
    reset();
    // reset restores the fallback value
    expect(form.value).toStrictEqual({});
  });

  test('should override initial form handle data with draft data when store enabled', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?draftPriority=1', data);
    const value = {
      name: '',
      age: ''
    };
    const draft = {
      name: 'Draft',
      age: '30'
    };
    // store draft in advance to simulate a page refresh
    alovaInst.l2Cache.set(getStoragedKey(poster(value)), draft);

    const { form, onRestore } = useForm(poster, {
      initialForm: {
        value,
        handle: async () => {
          await delay(50);
          return {
            name: 'Remote',
            age: '18'
          };
        }
      },
      store: true
    });
    const restoreHandler = vi.fn();
    onRestore(restoreHandler);

    // draft data is restored after the handle response, so it wins
    await delay(150);
    expect(form.value).toStrictEqual(draft);
    expect(restoreHandler).toHaveBeenCalledTimes(1);
  });

  test('should support custom async draft store', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?customStore=1', data);
    const value = {
      name: '',
      age: ''
    };
    const draft = {
      name: 'Draft',
      age: '30'
    };
    const save = vi.fn(() => Promise.resolve());
    const restore = vi.fn(() => Promise.resolve(draft));
    const restoreHandler = vi.fn();
    const { form, reset, onRestore } = useForm(poster, {
      initialForm: {
        value,
        handle: async () => {
          await delay(50);
          return {
            name: 'Remote',
            age: '18'
          };
        }
      },
      store: { save, restore, debounce: 0 }
    });
    onRestore(restoreHandler);

    await delay(150);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(form.value).toStrictEqual(draft);
    expect(restoreHandler).toHaveBeenCalledTimes(1);
    // form changes are saved by the custom store
    expect(save).toHaveBeenCalled();
    expect(save).toHaveBeenLastCalledWith(draft);

    reset();
    expect(form.value).toStrictEqual(value);
  });

  test('should debounce custom draft save by default', async () => {
    const poster = (data: any) => alovaInst.Post('/saveData?customDebounce=1', data);
    const save = vi.fn(() => Promise.resolve());
    const restore = vi.fn(() => Promise.resolve(undefined));
    const { form } = useForm(poster, {
      initialForm: {
        name: '',
        age: ''
      },
      store: { save, restore }
    });

    form.value.name = 'Ming';
    form.value.age = '18';
    await delay(100);
    // default debounce is 500ms, no save yet
    expect(save).not.toHaveBeenCalled();

    await delay(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith({
      name: 'Ming',
      age: '18'
    });
  });
});
