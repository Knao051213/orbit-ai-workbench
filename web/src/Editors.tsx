import { useState, type FormEvent } from 'react';
import { CheckCircle2, LoaderCircle, PlugZap, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { api, Face, Modal, type Person, type Config } from './shared';

type Actions = { close: () => void; updated: (notice: string) => void };

export function EditAgent({ agent, close, updated }: { agent: Person } & Actions) {
  const [data, set] = useState(agent);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const edit = !!agent.id;
  async function submit(e: FormEvent, remove = false) {
    e.preventDefault();
    if (remove && !window.confirm('确定删除「' + agent.name + '」？历史任务仍可查看。')) return;
    setBusy(true);
    try {
      await api(
        edit ? 'agents/' + agent.id : 'agents',
        remove ? 'DELETE' : edit ? 'PUT' : 'POST',
        remove ? undefined : data,
      );
      updated(remove ? '智能体已删除' : edit ? '已更新智能体' : '智能体已创建');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={edit ? '编辑智能体' : '创建智能体'} close={close}>
      <form onSubmit={(e) => submit(e)}>
        <div className="faceList">
          {Array.from({ length: 8 }, (_, i) => (
            <button
              type="button"
              aria-label={'头像 ' + (i + 1)}
              key={i}
              className={data.face === i ? 'chosen' : ''}
              onClick={() => set({ ...data, face: i })}
            >
              <Face index={i} size={38} />
            </button>
          ))}
        </div>
        <label>
          智能体名称
          <input
            required
            maxLength={20}
            placeholder="例如 产品经理"
            value={data.name}
            onChange={(e) => set({ ...data, name: e.target.value })}
          />
        </label>
        <label>
          职责简介
          <input
            required
            maxLength={60}
            placeholder="例如 拆解用户需求，制定迭代计划"
            value={data.bio}
            onChange={(e) => set({ ...data, bio: e.target.value })}
          />
        </label>
        <label>
          角色指令
          <textarea
            rows={5}
            required
            maxLength={4000}
            placeholder="描述它的工作方式、专业能力和交付标准…"
            value={data.prompt}
            onChange={(e) => set({ ...data, prompt: e.target.value })}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          {edit && (
            <button
              type="button"
              aria-label="删除智能体"
              className="icon danger push"
              disabled={busy}
              onClick={(e) => submit(e, true)}
            >
              <Trash2 />
            </button>
          )}
          <button type="button" className="light" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={busy}>
            {edit ? '保存修改' : '创建智能体'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Settings({ config, close, updated }: { config: Config } & Actions) {
  const [data, set] = useState({
    provider: config.provider,
    url: config.url,
    model: config.model,
    key: '',
  });
  const [busy, busySet] = useState('');
  const [status, report] = useState({ ok: false, text: '' });
  const saved = config.saved.includes(data.url.trim().replace(/\/+$/, ''));
  function change(next: Partial<typeof data>) {
    report({ ok: false, text: '' });
    set({ ...data, ...next });
  }
  async function send(action: string) {
    if (action === 'clear' && !window.confirm('清除此地址在本机保存的 API Key？')) return;
    busySet(action);
    report({ ok: false, text: '' });
    try {
      await api('settings/' + action, 'POST', data);
      if (action === 'test') report({ ok: true, text: '连接成功，模型已响应。' });
      else updated(action === 'clear' ? '密钥已清除' : '模型设置已保存');
    } catch (err) {
      report({ ok: false, text: (err as Error).message });
    } finally {
      busySet('');
    }
  }
  return (
    <Modal title="模型设置" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send('save');
        }}
        autoComplete="off"
      >
        <fieldset disabled={!!busy}>
          <label>
            服务商
            <select
              value={data.provider}
              onChange={(e) => {
                const provider = e.target.value;
                const [url, model] = config.presets[provider];
                change({ provider, url, model, key: '' });
              }}
            >
              {Object.keys(config.presets).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            接口地址 · Base URL
            <input
              type="url"
              required
              value={data.url}
              onChange={(e) => change({ url: e.target.value, key: '' })}
              placeholder="https://api.example.com/v1"
            />
          </label>
          <label>
            模型 ID
            <input
              required
              value={data.model}
              onChange={(e) => change({ model: e.target.value })}
              maxLength={160}
            />
          </label>
          <label>
            API Key {saved && <span className="success"> · 已加密保存</span>}
            <input
              autoComplete="new-password"
              type="password"
              placeholder={
                saved
                  ? '留空保留已存密钥'
                  : data.provider === 'Ollama'
                    ? '本地模型可留空'
                    : '输入服务商密钥'
              }
              value={data.key}
              onChange={(e) => change({ key: e.target.value })}
            />
          </label>
          <p className="hint">
            <ShieldCheck />
            密钥由 Windows 当前账户加密。任务内容及附件文本将发送至所选模型服务。
          </p>
          {saved && (
            <button type="button" className="link danger" onClick={() => send('clear')}>
              清除此接口的密钥
            </button>
          )}
          {status.text && (
            <p className={status.ok ? 'success feedback' : 'error feedback'}>
              {status.ok ? <CheckCircle2 /> : <XCircle />}
              {status.text}
            </p>
          )}
          <div className="actions">
            <button type="button" className="light push" onClick={() => send('test')}>
              {busy === 'test' ? <LoaderCircle className="spin" /> : <PlugZap />}测试连接
            </button>
            <button type="button" className="light" onClick={close}>
              取消
            </button>
            <button className="primary">保存设置</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
