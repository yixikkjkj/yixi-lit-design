/**
 * 表单关联辅助（基于 ElementInternals）。
 *
 * Light DOM 组件如果内部没有原生控件，就无法参与 `<form>`。这里把
 * `attachInternals()` 的样板收敛到一处，子类只需要提供取值与校验策略。
 *
 * 不支持 `ElementInternals` 的浏览器（Safari 16.4 之前等）会静默降级：
 * 组件本身仍可用，只是不进 FormData。
 */

export interface FormAssociatedOptions {
  /** 当前值；null 表示不提交（例如未勾选的开关） */
  getValue: () => string | null;
  /** 返回错误文案表示无效，null 表示有效 */
  getValidity?: () => string | null;
  /** 默认值，用于 form.reset() */
  getDefaultValue?: () => string | null;
  /** 重置时回调 */
  onReset?: () => void;
}

interface InternalsLike {
  setFormValue: (value: string | null) => void;
  setValidity: (flags: ValidityStateFlags, message?: string) => void;
  form: HTMLFormElement | null;
}

export class FormAssociated {
  private readonly host: HTMLElement;
  private readonly options: FormAssociatedOptions;
  private readonly internals: InternalsLike | null;
  private onResetBound = false;

  constructor(host: HTMLElement, options: FormAssociatedOptions) {
    this.host = host;
    this.options = options;
    const attach = (host as unknown as { attachInternals?: () => InternalsLike }).attachInternals;
    this.internals = typeof attach === 'function' ? attach.call(host) : null;
  }

  /** 是否真正接入了原生表单 */
  get supported(): boolean {
    return this.internals !== null;
  }

  /** 元素已连接后调用：设置初始值并挂上 reset 监听 */
  connect(): void {
    this.sync();
    if (this.onResetBound) return;
    const form = this.internals?.form;
    if (form) {
      form.addEventListener('reset', this.onFormReset);
      this.onResetBound = true;
    }
  }

  /** 值变化后调用 */
  sync(): void {
    const internals = this.internals;
    if (!internals) return;
    internals.setFormValue(this.options.getValue());
    const error = this.options.getValidity?.() ?? null;
    if (error) {
      // 用一个通用的自定义错误位表达"未满足要求"
      internals.setValidity({ customError: true }, error);
    } else {
      internals.setValidity({});
    }
  }

  destroy(): void {
    if (!this.onResetBound) return;
    this.internals?.form?.removeEventListener('reset', this.onFormReset);
    this.onResetBound = false;
  }

  private onFormReset = () => {
    this.options.onReset?.();
    this.sync();
  };
}
