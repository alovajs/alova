/* eslint-disable @typescript-eslint/no-unused-vars */
import { createAlova } from 'alova';
import { DraftStoreConfig, FormStatus, useForm } from 'alova/client';
import vueHook from 'alova/vue';

const emptyRequestAdapter = () => ({
  response: () => Promise.resolve({}),
  headers: () => Promise.resolve({}),
  abort: () => {}
});
const baseURL = process.env.NODE_BASE_URL;
const VueAlovaInst = createAlova({
  baseURL,
  statesHook: vueHook,
  cacheFor: null,
  requestAdapter: emptyRequestAdapter
});

interface Info {
  name: string;
  age: number;
}
const info = {} as Info;

describe('useForm types', () => {
  test('initialForm set to a sync function', () => {
    const useFormState = useForm(
      form => {
        // the form is partial before the function responds
        assertType<Partial<Info>>(form);
        // @ts-expect-error
        assertType<number>(form);
        return VueAlovaInst.Get('/unit-test');
      },
      {
        initialForm: () => info
      }
    );
    assertType<Partial<Info>>(useFormState.form.value);
    assertType<FormStatus>(useFormState.status.value);
  });

  test('initialForm set to an async function', () => {
    useForm(
      form => {
        assertType<Partial<Info>>(form);
        // @ts-expect-error
        assertType<number>(form);
        return VueAlovaInst.Get('/unit-test');
      },
      {
        initialForm: () => Promise.resolve(info)
      }
    );
  });

  test('initialForm set to a {handle} object without value', () => {
    useForm(
      form => {
        // the form type is the partial return type of handle
        assertType<Partial<Info>>(form);
        // @ts-expect-error
        assertType<number>(form);
        return VueAlovaInst.Get('/unit-test');
      },
      {
        initialForm: {
          handle: () => Promise.resolve(info)
        }
      }
    );
  });

  test('initialForm set to a form data object', () => {
    useForm(
      form => {
        assertType<Info>(form);
        return VueAlovaInst.Get('/unit-test');
      },
      {
        initialForm: info
      }
    );
  });

  test('store set to custom draft config', () => {
    const draftStore: DraftStoreConfig<Partial<Info>> = {
      save: () => Promise.resolve(),
      restore: () => Promise.resolve(info)
    };
    const useFormState = useForm(
      form => {
        assertType<Partial<Info>>(form);
        return VueAlovaInst.Get('/unit-test');
      },
      {
        initialForm: {
          value: {},
          handle: () => Promise.resolve(info)
        },
        store: draftStore,
        resetAfterSubmit: true,
        // @deprecated but keeps working
        resetAfterSubmiting: true
      }
    );
    // @deprecated but keeps working
    assertType<boolean>(useFormState.loading.value);
  });
});
