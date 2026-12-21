import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowDownToLine, X, Check, LoaderCircle } from 'lucide-react';

export type Person = { id: string; name: string; bio: string; prompt: string; face: number };
export type Config = {
  provider: string;
  url: string;
  model: string;
  presets: Record<string, [string, string]>;
  saved: string[];
};
export type Summary = {
  id: string;
  title: string;
  status: string;
  created: number;
  tokens: number;
  phase: string;
  model: string;
  members: number[];
  auto: boolean;
  attachment: string;
};
export type Step = {
  id: string;
  name: string;
  face: number;
  status: string;
  goal: string;
  output: string;
  tools: { label: string; ok: boolean }[];
};
export type Task = Omit<Summary, 'members'> & {
  steps: Step[];
  notes: string[];
  error: string;
  prompt: string;
  repo?: string;
  branch?: string;
  provider: string;
};
export type State = { agents: Person[]; tasks: Summary[]; settings: Config };
export const ongoing = (status: string) => status === 'running' || status === 'queued';
export const labels: Record<string, string> = {
  running: '执行中',
  queued: '排队中',
  pending: '等待中',
  done: '已完成',
  failed: '失败',
  cancelled: '已停止',
  review: '待确认',
};
export const dateText = (stamp: number) => {
  const date = new Date(stamp * 1000);
  const today = new Date();
  const prefix =
    date.toDateString() === today.toDateString()
      ? '今天'
      : date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  return prefix + ' ' + date.toTimeString().slice(0, 5);
};
export const modelName = (name: string) => (name === 'deepseek-flash' ? 'DeepSeek Flash' : name);

export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const headers: Record<string, string> = { 'x-orbit': '1' };
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + path, {
    method,
    headers,
    body: form ? body : JSON.stringify(body),
  });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new Error(value?.detail || '暂时无法完成操作，请检查本地服务。');
  return value;
}

export function Face({ index, size = 42 }: { index: number; size?: number }) {
  return (
    <span
      className="face"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundPosition: ((index % 4) * 100) / 3 + '% ' + Math.floor(index / 4) * 100 + '%',
      }}
    />
  );
}

export function Status({ status }: { status: string }) {
  return (
    <span className={'status ' + status}>
      {ongoing(status) ? <LoaderCircle size={13} className="spin" /> : <i />}
      {labels[status]}
    </span>
  );
}

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={box}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modalBox">
        <div className="titleLine">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Downloads({ id }: { id: string }) {
  return (
    <div className="downloads">
      {[
        ['docx', 'Word'],
        ['xlsx', 'Excel'],
        ['md', 'Markdown'],
      ].map(([format, label]) => (
        <a href={'/api/files/' + id + '/' + format} key={format} className="light">
          <ArrowDownToLine />
          {label}
        </a>
      ))}
    </div>
  );
}

export function BtnCheck({ checked }: { checked: boolean }) {
  return (
    <span className={'check ' + (checked ? 'checked' : '')}>
      {checked && <Check size={13} strokeWidth={3} />}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
