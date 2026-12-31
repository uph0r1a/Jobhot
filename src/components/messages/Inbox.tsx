import { TIME_ZONE, vietnamToday } from '../../lib/format';
import i18n from '../../i18n';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, Check, CheckCheck, Ellipsis, Search, Send, Smile, SquarePen, X } from 'lucide-react';
import type { z } from '../../lib/zod';
import * as schemas from '../../lib/apiSchemas';
import type { Compose } from '../../lib/api.generated';
import './inbox.css';

export interface Thread {
    id: number;
    jobId: number;
    title: string;
    name: string;
    company: string;
    preview: string | null;
    lastAt: string | null;
    unread: number;
    photo?: string;
    subtitle?: string;
    /** NEW-236: the posting was deleted; the history is shown, nothing can be added. */
    readOnly?: boolean;
}
export interface Message {
    id: number;
    mine: boolean;
    seen: boolean;
    sentAt: string;
    body: string;
}
export type RequestInbox = <T>(path: string, body?: object, schema?: z.ZodMiniType<T>) => Promise<T>;
interface Options {
    request: RequestInbox;
    initial?: number;
    english?: boolean;
    viewJob?: (thread: Thread) => void;
    header?: (threads: Thread[], open: (id: number) => void) => ReactNode;
}
const parse = (date: string) => new Date(/[Z+]|-\d\d:\d\d$/.test(date) ? date : date + 'Z');
const time = (date: string, en: boolean) => parse(date).toLocaleTimeString(en ? 'en-US' : 'vi-VN', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });
function day(date: string, en: boolean, short = false) {
    // NEW-32: "today" and "yesterday" are Vietnam's calendar days, like the dates shown.
    const d = parse(date),
        on = vietnamToday(d.getTime());
    if (on === vietnamToday()) return short ? time(date, en) : en ? 'Today' : i18n.t('Hôm nay');
    if (on === vietnamToday(Date.now() - 86_400_000)) return en ? 'Yesterday' : i18n.t('Hôm qua');
    return d.toLocaleDateString(en ? 'en-US' : 'vi-VN', { day: 'numeric', month: 'short', timeZone: TIME_ZONE, year: on.slice(0, 4) !== vietnamToday().slice(0, 4) ? 'numeric' : undefined });
}
function Face({ thread: t }: { thread: Thread }) {
    return (
        <span aria-hidden="true" className="jh-face">
            {t.photo ? (
                <img className="size-full rounded-full object-cover" src={t.photo} alt="" />
            ) : (
                t.name
                    .trim()
                    .split(/\s+/)
                    .map((w) => w[0])
                    .slice(-2)
                    .join('')
            )}
        </span>
    );
}
function Picker({ threads, open, close, en }: { threads: Thread[]; open: (id: number) => void; close: () => void; en: boolean }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [q, setQ] = useState('');
    useEffect(() => {
        dialog.current?.showModal();
    }, []);
    const results = threads.filter((t) => !t.readOnly && matches(t, q));
    return (
        <dialog ref={dialog} className="jh-picker" onClose={close}>
            <div className="jh-row">
                <strong>{en ? 'New message' : i18n.t('Tin nhắn mới')}</strong>
                <button type="button" aria-label={en ? 'Close' : i18n.t('Đóng')} onClick={close}>
                    <X />
                </button>
            </div>
            <SearchBox q={q} change={setQ} en={en} />
            {results.map((t) => (
                <button type="button" key={t.id} className="jh-choice" onClick={() => open(t.id)}>
                    <Face thread={t} />
                    <span>
                        <b>{t.name}</b>
                        <small>
                            {t.title} · {t.company}
                        </small>
                    </span>
                </button>
            ))}
            {!results.length && <p>{en ? 'No matching applications' : i18n.t('Không có đơn ứng tuyển phù hợp')}</p>}
        </dialog>
    );
}
const matches = (t: Thread, q: string) => [t.name, t.company, t.title, t.preview].join(' ').toLowerCase().includes(q.trim().toLowerCase());
function SearchBox({ q, change, en }: { q: string; change: (s: string) => void; en: boolean }) {
    const label = en ? 'Search conversations' : i18n.t('Tìm cuộc trò chuyện');
    return (
        <label className="jh-search">
            <Search size={18} />
            <input aria-label={label} placeholder={label} value={q} onChange={(e) => change(e.target.value)} />
            {q && (
                <button type="button" aria-label={en ? 'Clear' : i18n.t('Xóa')} onClick={() => change('')}>
                    <X size={16} />
                </button>
            )}
        </label>
    );
}
const INBOX_PAGE_SIZE = 50;
const INBOX_MAX_PAGES = 40;
export default function Inbox({ request, initial, english: en = false, viewJob, header }: Options) {
    const [threads, setThreads] = useState<Thread[]>();
    const [selected, setSelected] = useState(initial);
    const [mobile, setMobile] = useState(!!initial);
    const [unread, setUnread] = useState(false);
    const [q, setQ] = useState('');
    const [picker, setPicker] = useState(false);
    const [error, setError] = useState(false);
    const [total, setTotal] = useState(0);
    const seq = useRef(0);
    const pages = useRef(1);
    // The inbox is paged (API-01), newest activity first. Every refresh re-reads the pages loaded so far, and keeps reading until the conversation that
    // /messages?application=… points at is among them, so a link to an old conversation still opens it.
    const load = useCallback(async () => {
        const n = ++seq.current;
        try {
            const rows: Thread[] = [];
            let count = 0;
            for (let page = 1; page <= INBOX_MAX_PAGES; page += 1) {
                const data = await request(`?page=${page}&pageSize=${INBOX_PAGE_SIZE}`, undefined, schemas.paged(schemas.thread));
                rows.push(...data.items);
                count = data.total;
                const everything = data.items.length === 0 || rows.length >= data.total;
                const enough = page >= pages.current && (initial === undefined || rows.some((t) => t.id === initial));
                if (everything || enough) {
                    pages.current = Math.max(pages.current, page);
                    break;
                }
            }
            if (n === seq.current) {
                setThreads(rows);
                setTotal(count);
                setError(false);
                setSelected((prev) => prev ?? rows.find((t) => t.lastAt)?.id);
            }
        } catch {
            if (n === seq.current) setError(true);
        }
    }, [request, initial]);
    const more = () => {
        pages.current += 1;
        void load();
    };
    useEffect(() => {
        const start = setTimeout(() => void load(), 0);
        const timer = setInterval(() => {
            if (!document.hidden) void load();
        }, 8000);
        return () => {
            clearTimeout(start);
            clearInterval(timer);
        };
    }, [load]);
    const all = threads ?? [];
    const active = all.find((t) => t.id === selected);
    const count = all.filter((t) => t.unread).length;
    const filtered = all.filter((t) => (t.lastAt || t.id === selected) && (!unread || t.unread) && matches(t, q));
    const open = (id: number) => {
        setSelected(id);
        setMobile(true);
        setPicker(false);
        setUnread(false);
        setQ('');
    };
    const [wide, setWide] = useState(false);
    useEffect(() => {
        const screen = matchMedia('(min-width: 761px)');
        const update = () => setWide(screen.matches);
        update();
        screen.addEventListener('change', update);
        return () => screen.removeEventListener('change', update);
    }, []);
    return (
        <>
            {header?.(all, open)}
            <div className="jh-inbox">
                <div className="jh-heading">
                    <h1>{en ? 'Messages' : i18n.t('Tin nhắn')}</h1>
                    <button type="button" className="jh-primary" onClick={() => setPicker(true)}>
                        <SquarePen size={17} />
                        {en ? 'New message' : i18n.t('Tin nhắn mới')}
                    </button>
                </div>
                {error && (
                    <p role="alert">
                        {en ? 'Could not refresh inbox.' : i18n.t('Không thể tải hộp thư.')}{' '}
                        <button type="button" onClick={load}>
                            {en ? 'Retry' : i18n.t('Thử lại')}
                        </button>
                    </p>
                )}
                <div className={'jh-frame ' + (mobile && active ? 'jh-open' : '')}>
                    <aside className="jh-aside">
                        <div className="jh-filter">
                            <SearchBox q={q} change={setQ} en={en} />
                            <div className="jh-tabs">
                                <button type="button" aria-pressed={!unread} onClick={() => setUnread(false)}>
                                    {en ? 'All messages' : i18n.t('Tất cả')}
                                </button>
                                <button type="button" aria-pressed={unread} onClick={() => setUnread(true)}>
                                    {en ? 'Unread' : i18n.t('Chưa đọc')} {!!count && <span>{count}</span>}
                                </button>
                            </div>
                        </div>
                        <div className="jh-list">
                            {filtered.map((t) => (
                                <button type="button" key={t.id} className={'jh-item ' + (t.unread ? 'jh-bold' : '')} aria-current={selected === t.id} onClick={() => open(t.id)}>
                                    <Face thread={t} />
                                    <span className="jh-lines">
                                        <span className="jh-row">
                                            <b>{t.name}</b>
                                            <time>{t.lastAt && day(t.lastAt, en, true)}</time>
                                        </span>
                                        <span>{t.company}</span>
                                        <span className="jh-row">
                                            <span>{t.preview || t.title}</span>
                                            {!!t.unread && <i aria-label={en ? 'Unread' : i18n.t('Chưa đọc')} />}
                                        </span>
                                    </span>
                                </button>
                            ))}
                            {!!threads && threads.length < total && (
                                <button type="button" className="jh-more-threads" onClick={more}>
                                    {en ? 'Load more conversations' : i18n.t('Tải thêm cuộc trò chuyện')} ({threads.length}/{total})
                                </button>
                            )}
                            {!filtered.length && <p className="jh-empty">{threads ? (en ? 'No conversations found' : i18n.t('Không có cuộc trò chuyện')) : en ? 'Loading…' : i18n.t('Đang tải…')}</p>}
                        </div>
                    </aside>
                    {active && (wide || mobile) ? (
                        <Chat key={active.id} thread={active} request={request} en={en} back={() => setMobile(false)} refresh={load} viewJob={viewJob} />
                    ) : (
                        <p className="jh-empty">{threads && (en ? 'Choose a conversation or start a new message.' : i18n.t('Chọn cuộc trò chuyện hoặc gửi tin nhắn mới.'))}</p>
                    )}
                </div>
                {picker && <Picker threads={all} open={open} close={() => setPicker(false)} en={en} />}
            </div>
        </>
    );
}
function Chat({ thread: t, request, en, back, refresh, viewJob }: { thread: Thread; request: RequestInbox; en: boolean; back: () => void; refresh: () => void; viewJob?: Options['viewJob'] }) {
    const [items, setItems] = useState<Message[]>();
    const [more, setMore] = useState(false);
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [emoji, setEmoji] = useState(false);
    const [menu, setMenu] = useState(false);
    const [search, setSearch] = useState(false);
    const [term, setTerm] = useState('');
    const [failed, setFailed] = useState(false);
    const [sendError, setSendError] = useState(false);
    const scroller = useRef<HTMLDivElement>(null);
    const text = useRef<HTMLTextAreaElement>(null);
    const scrollDown = useRef(true);
    const version = useRef(0);
    const load = useCallback(
        async (before?: number) => {
            const n = ++version.current;
            try {
                const data = await request(`/${t.id}${before ? '?before=' + before : ''}`, undefined, schemas.chatMessages);
                if (version.current !== n) return;
                setFailed(false);
                const list = [...data].reverse();
                setItems((prev) => {
                    if (!prev?.length || (!list.length && !before)) return list;
                    const ids = new Set(list.map((m) => m.id));
                    const kept = prev.filter((m) => !ids.has(m.id));
                    return before ? [...list, ...kept] : [...kept, ...list];
                });
                if (before || !scroller.current?.querySelector('time')) setMore(data.length === 50);
                const last = data[0];
                if (!before && last && !document.hidden && data.some((m) => !m.mine && !m.seen)) {
                    await request(`/${t.id}/read/${last.id}`, {});
                    refresh();
                }
            } catch {
                if (version.current === n) setFailed(true);
            }
        },
        [request, t.id, refresh],
    );
    useEffect(() => {
        const start = setTimeout(() => void load(), 0);
        const poll = () => {
            if (!document.hidden) void load();
        };
        document.addEventListener('visibilitychange', poll);
        const timer = setInterval(poll, 5000);
        return () => {
            clearTimeout(start);
            clearInterval(timer);
            document.removeEventListener('visibilitychange', poll);
        };
    }, [load]);
    const last = items?.at(-1)?.id;
    useEffect(() => {
        const el = scroller.current;
        if (el && scrollDown.current) el.scrollTop = el.scrollHeight;
    }, [last]);
    async function send() {
        const body = draft.trim();
        if (!body || busy) return;
        setBusy(true);
        setEmoji(false);
        setSendError(false);
        try {
            await request(`/${t.id}`, { body } satisfies Compose);
            setDraft('');
            setTerm('');
            setSearch(false);
            scrollDown.current = true;
            refresh();
            await load();
        } catch {
            setSendError(true);
        } finally {
            setBusy(false);
            text.current?.focus();
        }
    }
    const visible = items?.filter((m) => m.body.toLowerCase().includes(term.toLowerCase()));
    return (
        <section className="jh-chat" aria-label={t.name}>
            <div className="jh-top">
                <button type="button" className="jh-back" aria-label={en ? 'Back' : i18n.t('Trở về')} onClick={back}>
                    <ArrowLeft />
                </button>
                <Face thread={t} />
                <div className="jh-person">
                    <strong>{t.name}</strong>
                    <small>{t.subtitle || t.company}</small>
                </div>
                {!t.readOnly && (
                    <button type="button" className="jh-view" onClick={() => (viewJob ? viewJob(t) : window.location.assign(`/jobs/${t.jobId}`))}>
                        {en ? 'View job' : 'Xem tin'}
                        <ArrowUpRight size={16} />
                    </button>
                )}
                <button type="button" aria-expanded={menu} aria-label={en ? 'More options' : i18n.t('Tùy chọn')} onClick={() => setMenu(!menu)}>
                    <Ellipsis />
                </button>
                {menu && (
                    <div className="jh-pop">
                        <button
                            type="button"
                            onClick={() => {
                                setSearch(!search);
                                setTerm('');
                                setMenu(false);
                            }}
                        >
                            {search ? (en ? 'Close search' : i18n.t('Đóng')) : en ? 'Search in conversation' : i18n.t('Tìm trong hội thoại')}
                        </button>
                    </div>
                )}
            </div>
            {search ? (
                <SearchBox q={term} change={setTerm} en={en} />
            ) : (
                <div className="jh-context">
                    <BriefcaseBusiness size={16} />
                    <span>{t.title}</span>
                    <em>·</em>
                    {t.company}
                </div>
            )}
            <div
                className="jh-scroll"
                role="log"
                ref={scroller}
                onScroll={(e) => {
                    const el = e.currentTarget;
                    scrollDown.current = el.scrollHeight - el.clientHeight - el.scrollTop < 65;
                }}
            >
                {more && (
                    <button type="button" className="jh-more" onClick={() => load(items?.[0]?.id)}>
                        {en ? 'Earlier messages' : i18n.t('Tin nhắn trước')}
                    </button>
                )}
                {failed && (
                    <button type="button" onClick={() => load()}>
                        {en ? 'Unable to load. Retry' : i18n.t('Không tải được. Thử lại')}
                    </button>
                )}
                {visible?.length === 0 && (
                    <p className="jh-empty">
                        {term
                            ? en
                                ? 'No matches'
                                : i18n.t('Không tìm thấy')
                            : t.readOnly
                              ? en
                                  ? 'No messages'
                                  : i18n.t('Chưa có tin nhắn')
                              : en
                                ? 'Send the first message'
                                : i18n.t('Gửi tin nhắn đầu tiên')}
                    </p>
                )}
                {visible?.map((m, i) => {
                    const date = day(m.sentAt, en);
                    const prev = visible[i - 1];
                    return (
                        <div key={m.id}>
                            {(!prev || day(prev.sentAt, en) !== date) && <div className="jh-day">{date}</div>}
                            <div className={'jh-msg ' + (m.mine ? 'jh-mine' : '')}>
                                {!m.mine && <Face thread={t} />}
                                <div>
                                    <p>{m.body}</p>
                                    <time>
                                        {time(m.sentAt, en)}
                                        {m.mine && (m.seen ? <CheckCheck size={15} aria-label={en ? 'Read' : i18n.t('Đã đọc')} /> : <Check size={14} aria-label={en ? 'Sent' : i18n.t('Đã gửi')} />)}
                                    </time>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
            {sendError && <p role="alert">{en ? 'Message not sent. Please try again.' : i18n.t('Chưa gửi được. Vui lòng thử lại.')}</p>}
            {t.readOnly ? (
                <p role="status" className="jh-closed">
                    {en ? 'This job post was removed, so no more messages can be sent.' : i18n.t('Tin tuyển dụng đã bị gỡ nên không thể gửi thêm tin nhắn.')}
                </p>
            ) : (
                <form
                    className="jh-composer"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void send();
                    }}
                >
                    <textarea
                        ref={text}
                        rows={1}
                        maxLength={2000}
                        readOnly={busy}
                        aria-label={en ? 'Message' : i18n.t('Tin nhắn')}
                        placeholder={en ? 'Type a message...' : i18n.t('Nhập tin nhắn…')}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void send();
                            }
                        }}
                    />
                    <button type="button" aria-label="Emoji" aria-expanded={emoji} onClick={() => setEmoji(!emoji)}>
                        <Smile size={21} />
                    </button>
                    {emoji && (
                        <div className="jh-pop">
                            {['😊', '👍', '🎉', '👋', '❤️', '🙏'].map((s) => (
                                <button
                                    key={s}
                                    type="button"
                                    onClick={() => {
                                        if (draft.length + s.length <= 2000) setDraft(draft + s);
                                        setEmoji(false);
                                        text.current?.focus();
                                    }}
                                >
                                    {s}
                                </button>
                            ))}
                        </div>
                    )}
                    <button type="submit" className="jh-primary" disabled={busy || !draft.trim()} aria-label={en ? 'Send' : i18n.t('Gửi')}>
                        <Send size={18} />
                    </button>
                </form>
            )}
        </section>
    );
}
