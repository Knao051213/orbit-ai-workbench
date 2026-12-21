import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleStop,
  Copy,
  FileText,
  LoaderCircle,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, dateText, Downloads, Face, modelName, ongoing, Status, type Task } from './shared';

function Content({ text }: { text: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) =>
            /^https?:\/\//.test(href || '') ? (
              <a target="_blank" rel="noreferrer" href={href}>
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          table: ({ children }) => (
            <div className="scroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}

type Props = {
  id: string;
  back: () => void;
  open: (id: string) => void;
  refresh: () => void;
  inform: (message: string) => void;
  follow: (task: Task) => void;
};
export default function TaskDetail({ id, back, open, refresh, inform, follow }: Props) {
  const [task, set] = useState<Task>();
  const [busy, setBusy] = useState(false);
  const [err, showError] = useState('');
  const [revision, revise] = useState(0);
  const [copied, copy] = useState(false);
  useEffect(() => {
    let disposed = false;
    let stream: EventSource | undefined;
    const update = (value: Task) => {
      if (disposed) return;
      showError('');
      set(value);
      if (!ongoing(value.status)) {
        stream?.close();
        refresh();
      }
    };
    api<Task>('tasks/' + id)
      .then((value) => {
        if (disposed) return;
        if (ongoing(value.status)) {
          stream = new EventSource('/api/tasks/' + id + '/stream');
          stream.onmessage = (event) => update(JSON.parse(event.data));
          stream.onerror = () => showError('连接中断，正在自动重连…');
        }
        update(value);
      })
      .catch((err) => showError(err.message));
    return () => {
      disposed = true;
      stream?.close();
    };
  }, [id, revision, refresh]);

  async function action(name: string) {
    if (name === 'delete' && !confirm('删除此任务及其生成的文件？')) return;
    setBusy(true);
    try {
      if (name === 'delete') {
        await api('tasks/' + id, 'DELETE');
        back();
      } else {
        const next = await api<Task>('tasks/' + id + '/' + name, 'POST');
        if (next.id !== id) open(next.id);
        else {
          set(next);
          revise((n) => n + 1);
        }
      }
      refresh();
    } catch (e) {
      inform((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!task) return <div className="empty">{err || '读取任务中…'}</div>;
  const running = ongoing(task.status);
  const finished = task.status === 'done';
  const result = task.steps.at(-1)?.output || '';
  return (
    <div className="taskPage enter">
      <div className="titleLine">
        <button className="plain" onClick={back}>
          <ArrowLeft />
          返回
        </button>
        {!running && (
          <button
            className="icon danger"
            title="删除任务"
            onClick={() => action('delete')}
            disabled={busy}
          >
            <Trash2 />
          </button>
        )}
      </div>
      <div className="taskTitle">
        <h1>{task.title}</h1>
        <Status status={task.status} />
      </div>
      <div className="smallMeta">
        {dateText(task.created)} · {modelName(task.model)} · {task.tokens.toLocaleString()} tokens
      </div>
      <div className="request">
        {task.prompt}
        {task.notes.map((n, i) => (
          <small key={i}>
            <CheckCircle2 />
            {n}
          </small>
        ))}
      </div>
      {err && <p className="error">{err}</p>}
      <div className="sectionTitle">
        <h2>执行过程</h2>
        {(running || task.status === 'review') && (
          <button className="light" disabled={busy} onClick={() => action('stop')}>
            <CircleStop />
            停止任务
          </button>
        )}
      </div>
      {running && !task.steps.length && (
        <div className="wait">
          <LoaderCircle className="spin" />
          {task.phase}
        </div>
      )}
      <div className="steps">
        {task.steps.map((s, i) => (
          <div className="step" key={i}>
            <div className="rail">
              {s.status === 'done' ? (
                <CheckCircle2 className="green" />
              ) : s.status === 'running' ? (
                <LoaderCircle className="spin orange" />
              ) : (
                <Circle />
              )}
            </div>
            <div className="stepBody">
              <div className="stepRow">
                <Face index={s.face} size={32} />
                <b>{s.name}</b>
                <span>{s.goal}</span>
              </div>
              {!!s.tools.length && (
                <div className="tools">
                  {s.tools.map((tool, j) => (
                    <a
                      key={j}
                      href={
                        'https://github.com/' +
                        task.repo +
                        '/tree/' +
                        task.branch +
                        '/' +
                        tool.label.split('/').map(encodeURIComponent).join('/')
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      <FileText />
                      {tool.label} {tool.ok ? '已读取' : '未完成'}
                    </a>
                  ))}
                </div>
              )}
              {s.status === 'running' && (
                <div className="stream">{s.output ? <Content text={s.output} /> : task.phase + '…'}</div>
              )}
              {!!s.output && s.status !== 'running' && !(i === task.steps.length - 1 && finished) && (
                <details>
                  <summary>
                    <ChevronRight />
                    查看阶段成果
                  </summary>
                  <Content text={s.output} />
                </details>
              )}
            </div>
          </div>
        ))}
      </div>
      {task.status === 'review' && (
        <div className="reviewBox">
          核对以上分工，确认后将按顺序执行。
          <button className="primary" disabled={busy} onClick={() => action('approve')}>
            <Check />
            确认执行
          </button>
        </div>
      )}
      {['failed', 'cancelled'].includes(task.status) && (
        <div className="reviewBox">
          {task.error || '任务已停止。'}
          <button className="light" disabled={busy} onClick={() => action('retry')}>
            <RotateCcw />
            重新执行
          </button>
        </div>
      )}
      {finished && (
        <section className="deliverable">
          <div className="titleLine">
            <h2>任务成果</h2>
            <button
              className="plain"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(result);
                  copy(true);
                  setTimeout(() => copy(false), 1800);
                } catch {
                  inform('请选中文字后复制。');
                }
              }}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? '已复制' : '复制'}
            </button>
          </div>
          <Content text={result} />
          <div className="resultBar">
            <Downloads id={id} />
            <button className="primary" onClick={() => follow(task)}>
              继续完善
              <ArrowRight />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
