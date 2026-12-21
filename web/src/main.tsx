import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Bot,
  Boxes,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  FolderClosed,
  Github,
  Home,
  Layers3,
  ListChecks,
  LoaderCircle,
  Menu,
  PanelLeft,
  Paperclip,
  PenLine,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
  X,
  Zap,
} from 'lucide-react';
import {
  api,
  BtnCheck,
  dateText,
  Downloads,
  Empty,
  Face,
  labels,
  modelName,
  ongoing,
  Status,
  type Person,
  type State,
  type Summary,
  type Task,
} from './shared';
import { EditAgent, Settings } from './Editors';
import TaskDetail from './TaskDetail';
import illustration from './orbit.png';
import './style.css';

const nav = [
  { id: 'home', name: '工作台', icon: Home },
  { id: 'agents', name: '智能体', icon: Bot },
  { id: 'tasks', name: '任务中心', icon: ListChecks },
  { id: 'files', name: '文件库', icon: FolderClosed },
  { id: 'usage', name: '用量统计', icon: ChartColumn },
];
const templates = [
  {
    title: '分析开源项目',
    icon: Github,
    text: '请分析 https://github.com/agentscope-ai/agentscope 的项目结构、扩展入口和许可证，读取关键目录并给出一份二次开发实施方案。',
  },
  {
    title: '解读数据表格',
    icon: FileSpreadsheet,
    text: '请分析我上传的表格，核对统计口径，概括趋势、异常与改进建议。用表格展示核心指标。',
  },
  {
    title: '撰写产品方案',
    icon: PenLine,
    text: '请为一款面向小团队的 AI 办公助手撰写产品方案，包含核心用户、典型场景、首版功能和验收标准。',
  },
  {
    title: '整理会议纪要',
    icon: ClipboardCheck,
    text: '请根据附件或下方的会议记录，整理决策、待办、负责人和截止日期。缺失的字段标记为待确认。\n',
  },
];
const shortBio: Record<string, string> = {
  '从材料中提取事实，核实来源': '资料检索与核实',
  '分析表格，解读业务趋势': '表格与趋势分析',
  '撰写文案，整理专业报告': '文案与报告创作',
  '解读代码，设计开发方案': '项目与代码分析',
  '核查细节，完善最终交付': '内容校对与审查',
};
const newPerson: Person = { id: '', name: '', prompt: '', bio: '', face: 5 };
const route = () => window.location.hash.slice(1) || 'home';

function App() {
  const [state, setState] = useState<State>();
  const [page, show] = useState(route);
  const [collapsed, collapse] = useState(false);
  const [mobile, openMenu] = useState(false);
  const [dialog, edit] = useState<Person | 'settings' | null>(null);
  const [message, tell] = useState('');
  const [issue, fail] = useState('');
  const [prompt, type] = useState('');
  const [selected, select] = useState<string[]>([]);
  const [review, confirmPlan] = useState(false);
  const [dropdown, drop] = useState(false);
  const [file, attach] = useState<File>();
  const [parent, reference] = useState<Pick<Task, 'id' | 'title'>>();
  const [sending, send] = useState(false);
  const [query, search] = useState('');
  const [filter, narrow] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++version.current;
    try {
      const fresh = await api<State>('state');
      if (seq === version.current) {
        setState(fresh);
        fail('');
      }
    } catch {
      fail('无法连接本地工作台，请确认服务已启动。');
    }
  }, []);
  const navigate = (id: string) => {
    if (id !== route()) location.hash = id;
    openMenu(false);
    drop(false);
    search('');
    narrow('');
    window.scrollTo(0, 0);
  };
  const openTask = (id: string) => navigate('task/' + id);
  const inform = (msg: string) => {
    tell(msg);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => tell(''), 3600);
  };
  function focus() {
    navigate('home');
    setTimeout(() => field.current?.focus(), 60);
  }
  function clearDraft() {
    type('');
    attach(undefined);
    reference(undefined);
    select([]);
    confirmPlan(false);
  }
  function start() {
    if ((prompt.trim() || file || parent) && !window.confirm('清空当前草稿，开始新任务？')) return;
    clearDraft();
    focus();
  }
  useEffect(() => {
    refresh();
    const hash = () => {
      show(route());
      search('');
      narrow('');
      openMenu(false);
      drop(false);
      window.scrollTo(0, 0);
      refresh();
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        drop(false);
        openMenu(false);
      }
      if (e.altKey && e.key.toLowerCase() === 'n' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        focus();
      }
    };
    window.addEventListener('hashchange', hash);
    window.addEventListener('keydown', keys);
    const id = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 6500);
    return () => {
      window.removeEventListener('hashchange', hash);
      window.removeEventListener('keydown', keys);
      clearInterval(id);
    };
  }, [refresh]);
  useEffect(() => {
    if (state) select((list) => list.filter((id) => state.agents.some((a) => a.id === id)));
  }, [state]);
  function choose(file?: File) {
    if (!file) return;
    if (!/\.(txt|md|pdf|docx|xlsx|csv)$/i.test(file.name))
      return inform('支持 TXT、MD、PDF、DOCX、XLSX 或 CSV。');
    if (file.size > 5242880) return inform('文件不能超过 5 MB。');
    attach(file);
  }
  async function launch() {
    if (sending) return;
    if (!prompt.trim()) {
      inform('先写下任务目标。');
      field.current?.focus();
      return;
    }
    const form = new FormData();
    form.set('prompt', prompt);
    form.set('members', selected.join(','));
    form.set('review', String(review));
    if (file) form.set('attachment', file);
    if (parent) form.set('parent', parent.id);
    send(true);
    try {
      const task = await api<Task>('tasks', 'POST', form);
      clearDraft();
      openTask(task.id);
      refresh();
    } catch (err) {
      inform((err as Error).message);
    } finally {
      send(false);
    }
  }

  if (!state)
    return (
      <div className="loading">
        {issue ? (
          <>
            <CircleAlert />
            {issue}
            <button className="light" onClick={refresh}>
              重试
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" />
        )}
      </div>
    );
  const { agents, tasks, settings } = state;
  const isTask = page.startsWith('task/');
  const title = isTask ? '任务详情' : nav.find((n) => n.id === page)?.name;
  const configured =
    settings.saved.includes(settings.url) ||
    /^http:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(settings.url);
  const complete = tasks.filter((t) => t.status === 'done');
  const listing = page === 'files' ? complete : tasks;
  const filtered = listing.filter(
    (t) => t.title.toLowerCase().includes(query.toLowerCase()) && (!filter || t.status === filter),
  );
  const people = selected.map((id) => agents.find((a) => a.id === id)).filter(Boolean) as Person[];
  const current =
    people.length === 0 ? '自动协作' : people.length === 1 ? people[0].name : people.length + ' 人协作';
  function rows(items: Summary[]) {
    return (
      <div className="rows">
        {items.map((t) => (
          <button className="taskRow" key={t.id} onClick={() => openTask(t.id)}>
            <span className="typeIcon">
              {t.attachment ? <FileText /> : t.auto ? <Layers3 /> : <Bot />}
            </span>
            <span className="rowTitle">{t.title}</span>
            <span className="group">
              {t.members.map((face, i) => (
                <Face index={face} key={i} size={29} />
              ))}
            </span>
            <Status status={t.status} />
            <time>{dateText(t.created)}</time>
            <ChevronRight />
          </button>
        ))}
      </div>
    );
  }
  const sectionTitle = (name: string, to: string, label: string) => (
    <div className="sectionTitle">
      <h2>{name}</h2>
      <button className="plain" onClick={() => navigate(to)}>
        {label}
        <ChevronRight size={15} />
      </button>
    </div>
  );
  const updated = (text: string) => {
    edit(null);
    refresh();
    inform(text);
  };
  const greet = new Date().getHours();
  return (
    <div className={'layout' + (collapsed ? ' compact' : '') + (mobile ? ' mobileOpen' : '')}>
      {mobile && <button className="overlay" aria-label="关闭菜单" onClick={() => openMenu(false)} />}
      <aside>
        <div className="brandLine">
          <button className="brand" onClick={() => navigate('home')}>
            <i className="orbitLogo" />
            <strong>Orbit</strong>
          </button>
          <button className="icon collapse" title="收起侧栏" onClick={() => collapse(true)}>
            <PanelLeft />
          </button>
          <button className="icon mobileOnly" title="关闭菜单" onClick={() => openMenu(false)}>
            <X />
          </button>
        </div>
        <button className="new" onClick={start}>
          <Plus />
          新建任务<kbd>Alt N</kbd>
        </button>
        <nav>
          {nav.map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              className={page === id || (isTask && id === 'tasks') ? 'active' : ''}
              onClick={() => navigate(id)}
            >
              <Icon />
              {name}
              {id === 'tasks' && tasks.some((t) => ongoing(t.status)) && <i className="activity" />}
            </button>
          ))}
        </nav>
        <div className="history">
          <div>最近任务</div>
          {tasks.slice(0, 7).map((t) => (
            <button
              key={t.id}
              className={page === 'task/' + t.id ? 'on' : ''}
              onClick={() => openTask(t.id)}
            >
              <span className={'dot ' + t.status} />
              <span>{t.title}</span>
            </button>
          ))}
          {!tasks.length && <small>还没有任务</small>}
        </div>
        <div className="bottom">
          <button className="settings" onClick={() => edit('settings')}>
            <Settings2 />
            模型设置
          </button>
          <div className="account">
            <span className="user">O</span>
            <div>
              <b>个人工作区</b>
              <small>
                <i />
                本机运行
              </small>
            </div>
          </div>
        </div>
      </aside>
      <div className="main" onClick={() => drop(false)}>
        <header>
          <button className="mobileOnly icon" aria-label="菜单" onClick={() => openMenu(true)}>
            <Menu />
          </button>
          {collapsed && (
            <button className="icon collapse" title="展开侧栏" onClick={() => collapse(false)}>
              <PanelLeft />
            </button>
          )}
          <span className="crumb">
            {isTask && (
              <>
                <button onClick={() => navigate('tasks')}>任务中心</button>
                <ChevronRight />
              </>
            )}
            {title}
          </span>
          <button className="currentModel" onClick={() => edit('settings')}>
            <i className={configured ? 'ready' : ''} />
            {configured ? modelName(settings.model) : '配置模型'}
            <ChevronDown size={14} />
          </button>
        </header>
        {issue && <p className="error center">{issue}</p>}
        <main>
          {page === 'home' && (
            <div className="enter home">
              <div className="hero">
                <div>
                  <h1>
                    {greet < 5
                      ? '夜深了'
                      : greet < 11
                        ? '早上好'
                        : greet < 14
                          ? '中午好'
                          : greet < 18
                            ? '下午好'
                            : '晚上好'}
                    ，今天想做什么？
                  </h1>
                  <p>描述任务，让智能体团队分工完成。</p>
                </div>
                <img src={illustration} alt="" />
              </div>
              <div
                className="composer"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  choose(e.dataTransfer.files[0]);
                }}
              >
                <textarea
                  ref={field}
                  aria-label="任务描述"
                  value={prompt}
                  disabled={sending}
                  placeholder="输入任务目标，或拖入文件作为参考…"
                  maxLength={6000}
                  onChange={(e) => type(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing)
                      launch();
                  }}
                />
                {(file || parent) && (
                  <div className="attachments">
                    {parent && (
                      <button onClick={() => reference(undefined)}>
                        <FileText />
                        引用 · {parent.title}
                        <X />
                      </button>
                    )}
                    {file && (
                      <button onClick={() => attach(undefined)}>
                        <Paperclip />
                        {file.name}
                        <X />
                      </button>
                    )}
                  </div>
                )}
                <div className="composerBar">
                  <input
                    type="file"
                    accept=".pdf,.docx,.csv,.xlsx,.txt,.md"
                    hidden
                    ref={upload}
                    onChange={(e) => {
                      choose(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    className="icon clip"
                    title="添加文件，最大 5 MB"
                    onClick={() => upload.current?.click()}
                  >
                    <Paperclip />
                  </button>
                  <span className="divider" />
                  <div className="chooser" onClick={(e) => e.stopPropagation()}>
                    <button className="selector" onClick={() => drop(!dropdown)}>
                      <UsersRound />
                      {current}
                      <ChevronDown size={14} />
                    </button>
                    {dropdown && (
                      <div className="popover">
                        <button
                          onClick={() => {
                            select([]);
                            drop(false);
                          }}
                        >
                          <Sparkles className="orange" />
                          自动协作{!people.length && <Check className="orange end" />}
                        </button>
                        <p>也可按执行顺序选择 1 至 5 人</p>
                        {agents.map((a) => {
                          const idx = selected.indexOf(a.id);
                          return (
                            <button
                              key={a.id}
                              onClick={() => {
                                if (idx < 0 && selected.length >= 5)
                                  return inform('最多选择 5 名成员。');
                                select(
                                  idx < 0 ? [...selected, a.id] : selected.filter((id) => id !== a.id),
                                );
                              }}
                            >
                              <Face index={a.face} size={27} />
                              {a.name}
                              <span className={'order ' + (idx > -1 ? 'filled' : '')}>
                                {idx > -1 ? idx + 1 : ''}
                              </span>
                            </button>
                          );
                        })}
                        <div className="actions">
                          <button className="primary" onClick={() => drop(false)}>
                            确定
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    className="review"
                    aria-pressed={review}
                    onClick={() => confirmPlan(!review)}
                    title="开始执行前，先确认任务计划"
                  >
                    <BtnCheck checked={review} />
                    先确认计划
                  </button>
                  <button
                    className="launch"
                    aria-label="执行任务"
                    title="执行任务 (Ctrl + Enter)"
                    onClick={launch}
                    disabled={sending}
                  >
                    {sending ? <LoaderCircle className="spin" /> : <ArrowUp size={23} />}
                  </button>
                </div>
              </div>
              <div className="templates">
                {templates.map(({ title, icon: Icon, text }) => (
                  <button
                    key={title}
                    onClick={() => {
                      type(text);
                      field.current?.focus();
                    }}
                  >
                    <Icon />
                    {title}
                  </button>
                ))}
              </div>
              {sectionTitle('我的智能体', 'agents', '管理智能体')}
              <div className="crew">
                {agents.slice(0, 5).map((a) => (
                  <button
                    className={'member ' + (selected.includes(a.id) ? 'picked' : '')}
                    key={a.id}
                    onClick={() => {
                      select([a.id]);
                      focus();
                    }}
                  >
                    <Face index={a.face} size={58} />
                    <b>{a.name}</b>
                    <small title={a.bio}>{shortBio[a.bio] || a.bio}</small>
                  </button>
                ))}
              </div>
              {sectionTitle('最近任务', 'tasks', '查看全部')}
              {tasks.length ? (
                rows(tasks.slice(0, 4))
              ) : (
                <Empty>提交任务后，可在这里查看进度与成果。</Empty>
              )}
            </div>
          )}
          {page === 'agents' && (
            <div className="enter">
              <div className="pageTitle">
                <h1>我的智能体</h1>
                <button className="primary" onClick={() => edit(newPerson)}>
                  <Plus />
                  创建智能体
                </button>
              </div>
              <div className="people">
                {agents.map((a) => (
                  <article key={a.id}>
                    <div className="titleLine">
                      <Face index={a.face} size={62} />
                      <button className="icon" aria-label={'编辑' + a.name} onClick={() => edit(a)}>
                        <PenLine />
                      </button>
                    </div>
                    <h3>{a.name}</h3>
                    <p>{a.bio}</p>
                    <button
                      className="plain"
                      onClick={() => {
                        select([a.id]);
                        focus();
                      }}
                    >
                      分配任务
                      <ArrowRight />
                    </button>
                  </article>
                ))}
              </div>
            </div>
          )}
          {(page === 'tasks' || page === 'files') && (
            <div className="enter">
              <div className="pageTitle">
                <h1>{title}</h1>
                <button className="primary" onClick={start}>
                  <Plus />
                  新建任务
                </button>
              </div>
              <div className="filters">
                <label className="search">
                  <Search />
                  <input
                    placeholder="搜索任务名称"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                {page === 'tasks' && (
                  <label className="filter">
                    <SlidersHorizontal />
                    <select value={filter} onChange={(e) => narrow(e.target.value)}>
                      <option value="">全部状态</option>
                      {Object.entries(labels)
                        .filter(([id]) => id !== 'pending')
                        .map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>
              {!filtered.length ? (
                <Empty>没有匹配的{page === 'tasks' ? '任务' : '成果文件'}</Empty>
              ) : page === 'tasks' ? (
                rows(filtered)
              ) : (
                <div className="fileRows">
                  {filtered.map((t) => (
                    <article className="fileRow" key={t.id}>
                      <button onClick={() => openTask(t.id)}>
                        <span className="typeIcon">
                          <FileText />
                        </span>
                        <div>
                          <b>{t.title}</b>
                          <small>{dateText(t.created)}</small>
                        </div>
                      </button>
                      <Downloads id={t.id} />
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
          {page === 'usage' && (
            <div className="enter">
              <div className="pageTitle">
                <h1>用量统计</h1>
              </div>
              <div className="totals">
                {[
                  ['任务总数', tasks.length],
                  ['已完成', complete.length],
                  ['累计 Tokens', tasks.reduce((n, t) => n + t.tokens, 0)],
                ].map(([label, num]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{num.toLocaleString()}</strong>
                  </div>
                ))}
              </div>
              <p className="usageHint">
                按本机保留的任务记录统计，包含各成员的输入和输出，以模型服务商返回的用量为准。
              </p>
              {tasks.map((t) => (
                <button className="usageRow" key={t.id} onClick={() => openTask(t.id)}>
                  <Zap />
                  <b>{t.title}</b>
                  <span>{modelName(t.model)}</span>
                  <strong>{t.tokens.toLocaleString()} tokens</strong>
                </button>
              ))}
            </div>
          )}
          {isTask && (
            <TaskDetail
              key={page}
              id={page.slice(5)}
              open={openTask}
              back={() => navigate('tasks')}
              refresh={refresh}
              inform={inform}
              follow={(task) => {
                clearDraft();
                reference(task);
                focus();
              }}
            />
          )}
          {!title && (
            <Empty>
              <button className="primary" onClick={() => navigate('home')}>
                <Boxes />
                回到工作台
              </button>
            </Empty>
          )}
        </main>
      </div>
      {dialog === 'settings' ? (
        <Settings config={settings} close={() => edit(null)} updated={updated} />
      ) : (
        dialog && <EditAgent agent={dialog} close={() => edit(null)} updated={updated} />
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
